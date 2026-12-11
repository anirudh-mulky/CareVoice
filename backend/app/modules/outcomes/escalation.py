"""Escalate alerts nobody opens.

An alert whose report is still unopened after ALERT_ESCALATE_AFTER_MINUTES is escalated to the
other doctors in the hospital; after ALERT_WARD_AFTER_MINUTES, to the ward phone. Each level
fires once per alert and is written to the events table (the audit trail), so the dashboard and
the timeline show it. After each level a StaffNotifier tells staff outside the app: a push
to doctors who turned on alert notifications, then an SMS to the ward phone.
"""

import asyncio
import logging
from datetime import UTC, datetime, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.channels.staff import StaffNotifier
from app.core.config import Settings
from app.core.db import Database
from app.core.events import ALERT_ESCALATED, REPORT_ALERT, DomainEvent, EventBus
from app.core.hospital import hospital_phone
from app.core.models import (
    ActorType,
    Discharge,
    DischargeStatus,
    Event,
    Hospital,
    Patient,
    Report,
    ReportStatus,
    ReportType,
    Role,
    User,
)

logger = logging.getLogger("carevoice.escalation")

LEVELS = ((1, "other_doctors"), (2, "ward"))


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
            hospital = session.get(Hospital, discharge.hospital_id)
            doctors = list(
                session.scalars(
                    select(User.name).where(
                        User.hospital_id == discharge.hospital_id, User.role == Role.doctor
                    )
                )
            )
            payload: dict[str, object] = {
                "level": level,
                "to": target,
                "waited_minutes": int(waited.total_seconds() // 60),
                "patient": patient.name if patient else "",
            }
            if target == "other_doctors":
                payload["doctors"] = doctors
            else:
                payload["ward_phone"] = hospital_phone(hospital)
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
                notifier.notify(
                    session,
                    bus,
                    discharge.hospital_id,
                    discharge.id,
                    level,
                    target,
                    ward if isinstance(ward, str) else None,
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
