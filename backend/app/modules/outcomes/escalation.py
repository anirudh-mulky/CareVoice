"""Escalate alerts nobody opens.

An alert whose report is still unopened after ALERT_ESCALATE_AFTER_MINUTES is escalated up the
hospital's own structure:
- level 1: the other doctors of the patient's department at that branch (then the branch's
  doctors, then the whole hospital, if the department has nobody else);
- level 2, after ALERT_WARD_AFTER_MINUTES: the ward's nurse station phone (then the branch's
  emergency phone, then HOSPITAL_PHONE). Each level
fires once per alert and is written to the events table (the audit trail), so the dashboard and
the timeline show it. After each level a StaffNotifier tells staff outside the app: a push
to doctors who turned on alert notifications, then an SMS to the ward phone.
"""

import asyncio
import logging
from datetime import UTC, datetime, timedelta

from sqlalchemy import ColumnElement, select
from sqlalchemy.orm import Session

from app.channels.staff import StaffNotifier
from app.core.config import Settings
from app.core.context import TREATING, display_name
from app.core.db import Database
from app.core.events import ALERT_ESCALATED, REPORT_ALERT, DomainEvent, EventBus
from app.core.hospital import hospital_phone
from app.core.models import (
    ActorType,
    Branch,
    Department,
    Designation,
    Discharge,
    DischargeStatus,
    Event,
    Hospital,
    Patient,
    Report,
    ReportStatus,
    ReportType,
    Role,
    StaffAssignment,
    User,
    Ward,
)

logger = logging.getLogger("carevoice.escalation")

LEVELS = ((1, "other_doctors"), (2, "ward"))
SENIORITY: dict[Designation | None, int] = {
    Designation.hod: 0,
    Designation.consultant: 1,
    Designation.resident: 2,
}


def _aware(value: datetime) -> datetime:
    return value if value.tzinfo else value.replace(tzinfo=UTC)


def _alert_started(session: Session, discharge: Discharge) -> datetime | None:
    event = session.scalars(
        select(Event)
        .where(Event.discharge_id == discharge.id, Event.type == REPORT_ALERT)
        .order_by(Event.created_at.desc())
    ).first()
    if event is not None:
        return _aware(event.created_at)
    report = session.scalars(
        select(Report)
        .where(Report.discharge_id == discharge.id, Report.type == ReportType.alert)
        .order_by(Report.created_at.desc())
    ).first()
    return _aware(report.created_at) if report else None


def _unopened(session: Session, discharge: Discharge) -> bool:
    return (
        session.scalars(
            select(Report.id).where(
                Report.discharge_id == discharge.id,
                Report.type == ReportType.alert,
                Report.confirmed_by_patient.is_(True),
                Report.status == ReportStatus.new,
            )
        ).first()
        is not None
    )


def _levels_done(session: Session, discharge: Discharge, since: datetime) -> set[int]:
    done: set[int] = set()
    for event in session.scalars(
        select(Event).where(Event.discharge_id == discharge.id, Event.type == ALERT_ESCALATED)
    ):
        if _aware(event.created_at) >= since:
            done.add(int(event.payload.get("level", 0)))
    return done


def level_one(session: Session, discharge: Discharge) -> dict[str, object]:
    """Who gets the level 1 escalation: the department's other doctors, else the branch's,
    else the hospital's. The treating consultant is left out (they already have it)."""
    department = (
        session.get(Department, discharge.department_id) if discharge.department_id else None
    )
    branch = session.get(Branch, discharge.branch_id) if discharge.branch_id else None
    place = branch.name.split(", ")[-1] if branch else ""

    def doctors(*where: ColumnElement[bool]) -> list[User]:
        query = select(User).where(
            User.hospital_id == discharge.hospital_id,
            User.role == Role.doctor,
            User.id != discharge.doctor_id,
        )
        if where:
            people = select(StaffAssignment.user_id).where(*where).scalar_subquery()
            query = query.where(User.id.in_(people))
        found = [
            u
            for u in session.scalars(query.order_by(User.created_at, User.name))
            if u.designation in TREATING
            and u.active is not False
            # A doctor whose registration nobody has checked yet can't take the patient on.
            and (u.registration_no is None or u.registration_verified_at is not None)
        ]
        found.sort(key=lambda u: SENIORITY.get(u.designation, 3))  # the HOD first
        return found

    found: list[User] = []
    scope, label = "hospital", "all doctors"
    if department is not None:
        found = doctors(StaffAssignment.department_id == department.id)
        scope, label = "department", f"{department.name} doctors at {place}"
    if not found and branch is not None:
        found = doctors(StaffAssignment.branch_id == branch.id)
        scope, label = "branch", f"all doctors at {place}"
    if not found:
        found = doctors()
        scope, label = "hospital", "all doctors"
    names = [display_name(u) for u in found]
    text = f"Escalated to {label}" + (f": {', '.join(names)}" if names else "")
    return {
        "doctors": names,
        "doctor_ids": [str(u.id) for u in found],
        "scope": scope,
        "department": department.name if department else None,
        "branch": branch.name if branch else None,
        "text": text,
    }


def level_two(session: Session, discharge: Discharge) -> dict[str, object]:
    """The phone for level 2: the ward's nurse station, else the branch's emergency number,
    else HOSPITAL_PHONE."""
    ward = session.get(Ward, discharge.ward_id) if discharge.ward_id else None
    branch = session.get(Branch, discharge.branch_id) if discharge.branch_id else None
    phone: str | None
    if ward is not None and ward.phone:
        phone, where = ward.phone, f"{ward.name} nurse station"
    elif branch is not None and branch.emergency_phone:
        phone, where = branch.emergency_phone, f"{branch.name} emergency"
    else:
        phone = hospital_phone(session.get(Hospital, discharge.hospital_id))
        where = "the hospital"
    return {
        "ward_phone": phone,
        "ward": ward.name if ward else None,
        "text": f"Called {where}" + (f", {phone}" if phone else ""),
    }


def escalate_due(
    session: Session,
    bus: EventBus,
    settings: Settings,
    now: datetime,
    notifier: StaffNotifier | None = None,
) -> int:
    """Escalate every open, unopened alert that has waited too long. Returns how many fired."""
    thresholds = {
        1: timedelta(minutes=settings.alert_escalate_after_minutes),
        2: timedelta(minutes=settings.alert_ward_after_minutes),
    }
    fired = 0
    for discharge in session.scalars(
        select(Discharge).where(Discharge.status == DischargeStatus.alert)
    ):
        since = _alert_started(session, discharge)
        if since is None or not _unopened(session, discharge):
            continue
        waited = now - since
        done = _levels_done(session, discharge, since)
        for level, target in LEVELS:
            if level in done or waited < thresholds[level]:
                continue
            patient = session.get(Patient, discharge.patient_id)
            payload: dict[str, object] = {
                "level": level,
                "to": target,
                "waited_minutes": int(waited.total_seconds() // 60),
                "patient": patient.name if patient else "",
            }
            if target == "other_doctors":
                payload.update(level_one(session, discharge))
            else:
                payload.update(level_two(session, discharge))
            bus.publish(
                session,
                DomainEvent(
                    type=ALERT_ESCALATED,
                    hospital_id=discharge.hospital_id,
                    discharge_id=discharge.id,
                    actor_type=ActorType.system,
                    payload=payload,
                ),
            )
            if notifier is not None:
                ward = payload.get("ward_phone")
                ids = payload.get("doctor_ids")
                notifier.notify(
                    session,
                    bus,
                    discharge.hospital_id,
                    discharge.id,
                    level,
                    target,
                    ward if isinstance(ward, str) else None,
                    user_ids=[str(i) for i in ids] if isinstance(ids, list) else None,
                )
            logger.warning(
                "Alert for %s unopened for %s min: escalated to %s",
                payload["patient"],
                payload["waited_minutes"],
                target,
            )
            fired += 1
    return fired


async def escalate_forever(
    db: Database, bus: EventBus, settings: Settings, notifier: StaffNotifier | None = None
) -> None:
    while True:
        await asyncio.sleep(settings.escalation_tick_seconds)
        try:
            with db.session() as session:
                escalate_due(session, bus, settings, datetime.now(UTC), notifier)
        except Exception:  # noqa: BLE001 - keep checking
            logger.exception("escalation tick failed")
