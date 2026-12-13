"""Demo data: seed from app/seed/*.json on first start, and reset to that seed.

Seed records use readable keys ("patient:ramesh") that map to stable UUIDs, so ids
and patient links are identical after every reset. All data is synthetic.
"""

import hashlib
import json
import secrets
import uuid
from datetime import UTC, date, datetime, time, timedelta
from pathlib import Path
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.ai.tasks.common import TemplateRef
from app.ai.tasks.extract_case_record.rules import run as read_case_record
from app.ai.tasks.extract_case_record.schema import ExtractCaseRecordInput, PageText
from app.core import models as m
from app.core.config import Settings
from app.core.db import Base, Database
from app.core.events import (
    DEMO_DAY_ADVANCED,
    DEMO_PASSWORDS_SET,
    DEMO_RESET,
    DEMO_SEEDED,
    REMINDER_DUE,
    DomainEvent,
    EventBus,
)
from app.core.seed_ids import seed_id as seed_id  # re-exported: tests use it from here

SEED_DIR = Path(__file__).resolve().parents[2] / "seed"
CONSENT_VERSION = "demo-v1"

COUNTED_TABLES: dict[str, type[Base]] = {
    "hospitals": m.Hospital,
    "branches": m.Branch,
    "departments": m.Department,
    "wards": m.Ward,
    "users": m.User,
    "staff_assignments": m.StaffAssignment,
    "staff_invites": m.StaffInvite,
    "patients": m.Patient,
    "carers": m.Carer,
    "templates": m.Template,
    "template_translations": m.TemplateTranslation,
    "discharges": m.Discharge,
    "messages": m.Message,
    "reports": m.Report,
    "events": m.Event,
    "scheduled_jobs": m.ScheduledJob,
    "access_tokens": m.AccessToken,
}


def _load(name: str, seed_dir: Path) -> list[dict[str, Any]]:
    data: list[dict[str, Any]] = json.loads((seed_dir / f"{name}.json").read_text("utf-8"))
    return data


def is_seeded(session: Session) -> bool:
    return (session.scalar(select(func.count()).select_from(m.Hospital)) or 0) > 0


def counts(session: Session) -> dict[str, int]:
    return {
        name: session.scalar(select(func.count()).select_from(model)) or 0
        for name, model in COUNTED_TABLES.items()
    }


def _id(key: str | None) -> uuid.UUID | None:
    return seed_id(key) if key else None


def _date(value: str | None) -> date | None:
    return date.fromisoformat(value) if value else None


def _password_hash(password: str | None) -> str | None:
    if not password:
        return None
    from app.core.context import hash_password  # scrypt; only when a demo password is set

    return hash_password(password)


def seed(
    session: Session,
    now: datetime | None = None,
    seed_dir: Path = SEED_DIR,
    staff_password: str | None = None,
) -> None:
    """Insert the demo data. Call on an empty database (see seed_if_empty).

    staff_password (DEMO_STAFF_PASSWORD, demo deploy only) lets every seeded person sign in
    with their work email or employee ID; without it they can only use "Try as"."""
    now = now or datetime.now(UTC)

    for h in _load("hospitals", seed_dir):
        session.add(
            m.Hospital(
                id=seed_id(h["key"]),
                name=h["name"],
                legal_name=h.get("legal_name"),
                short_code=h.get("short_code"),
                city=h["city"],
                phone=h.get("phone"),
                default_languages=h["default_languages"],
            )
        )
    session.flush()
    _seed_hierarchy(session, seed_dir)
    _seed_staff(session, seed_dir, now, _password_hash(staff_password))

    templates: dict[str, dict[str, Any]] = {}
    hospital_of_template: dict[str, uuid.UUID] = {}
    for t in _load("templates", seed_dir):
        templates[t["key"]] = t
        hospital_of_template[t["key"]] = seed_id(t["hospital"])
        session.add(
            m.Template(
                id=seed_id(t["key"]),
                version=t["version"],
                hospital_id=seed_id(t["hospital"]),
                doctor_id=seed_id(t["doctor"]),
                name=t["name"],
                condition=t["condition"],
                medicines=t["medicines"],
                dos=t["dos"],
                donts=t["donts"],
                red_flags=t["red_flags"],
                minor_symptoms=t["minor_symptoms"],
                reminders=t["reminders"],
                follow_up_day=t.get("follow_up_day"),
                department_id=_id(t.get("department")),
            )
        )
    session.flush()

    for tr in _load("template_translations", seed_dir):
        session.add(
            m.TemplateTranslation(
                template_id=seed_id(tr["template"]),
                version=tr["version"],
                language=tr["language"],
                hospital_id=hospital_of_template[tr["template"]],
                content=tr["content"],
                verified_by=tr.get("verified_by"),
            )
        )

    hospital_of_patient: dict[str, uuid.UUID] = {}
    patients = _load("patients", seed_dir)
    for p in patients:
        hospital_of_patient[p["key"]] = seed_id(p["hospital"])
        session.add(
            m.Patient(
                id=seed_id(p["key"]),
                hospital_id=seed_id(p["hospital"]),
                name=p["name"],
                age=p["age"],
                sex=p["sex"],
                phone=p.get("phone"),
                preferred_language=p["preferred_language"],
                consent_at=now - timedelta(days=5) if p.get("consented") else None,
                consent_version=CONSENT_VERSION if p.get("consented") else None,
                uhid=p.get("uhid"),
                locality=p.get("locality"),
                city=p.get("city"),
                pin_code=p.get("pin_code"),
                abha_address=p.get("abha_address"),
                home_branch_id=_id(p.get("home_branch")),
            )
        )
    session.flush()

    for p in patients:
        for c in p.get("carers", []):
            session.add(
                m.Carer(
                    id=seed_id(c["key"]),
                    hospital_id=seed_id(p["hospital"]),
                    patient_id=seed_id(p["key"]),
                    name=c["name"],
                    relation=c["relation"],
                    phone=c.get("phone"),
                    preferred_language=c["preferred_language"],
                    is_primary=c.get("is_primary"),
                )
            )
    session.flush()

    for d in _load("discharges", seed_dir):
        _seed_discharge(session, d, templates, hospital_of_patient, now)
    session.flush()

    if (seed_dir / "case_uploads.json").exists():
        for u in _load("case_uploads", seed_dir):
            _seed_case_upload(session, u, now)
        session.flush()


def _seed_case_upload(session: Session, u: dict[str, Any], now: datetime) -> None:
    """A case sheet already read, from synthetic page text (no photos, no AI key needed), so
    the record screen and its hand-off to the care card can be shown in demo mode."""
    hospital_id = seed_id(u["hospital"])
    upload = m.CaseUpload(
        id=seed_id(u["key"]),
        hospital_id=hospital_id,
        created_by=seed_id(u["created_by"]),
        status=m.UploadStatus.ready,
        created_at=now - timedelta(minutes=20),
        updated_at=now - timedelta(minutes=18),
    )
    session.add(upload)
    session.flush()  # pages point at the upload
    pages = [PageText(n=i, text=text) for i, text in enumerate(u["pages"], start=1)]
    for page in pages:
        session.add(
            m.CasePage(
                hospital_id=hospital_id,
                upload_id=upload.id,
                n=page.n,
                kind="text",
                content_type="text/plain",
                size_bytes=len(page.text.encode("utf-8")),
                storage_key=None,
                status=m.PageStatus.read,
                text=page.text,
            )
        )
    templates = [
        TemplateRef(name=t.name, condition=t.condition)
        for t in session.scalars(select(m.Template).where(m.Template.hospital_id == hospital_id))
    ]
    rec = read_case_record(ExtractCaseRecordInput(pages=pages, templates=templates))
    hospital = session.get(m.Hospital, hospital_id)
    rec.hospital_name = hospital.name if hospital else rec.hospital_name
    record = m.CaseRecordRow(
        id=seed_id(f"{u['key']}:record"),
        hospital_id=hospital_id,
        upload_id=upload.id,
        data=rec.model_dump(mode="json", exclude={"unclear_fields", "provenance"}),
        provenance=dict(rec.provenance),
        unclear_fields=list(rec.unclear_fields),
        status=m.CaseRecordStatus.draft,
    )
    session.add(record)
    session.flush()
    upload.record_id = record.id


def _seed_hierarchy(session: Session, seed_dir: Path) -> None:
    """Branches, then their departments, then wards (each needs the one before)."""
    for b in _load("branches", seed_dir):
        session.add(
            m.Branch(
                id=seed_id(b["key"]),
                hospital_id=seed_id(b["hospital"]),
                name=b["name"],
                short_code=b["short_code"],
                address_line=b["address_line"],
                locality=b["locality"],
                city=b["city"],
                district=b["district"],
                state=b["state"],
                pin_code=b["pin_code"],
                phone=b["phone"],
                emergency_phone=b["emergency_phone"],
                kpme_reg_no=b.get("kpme_reg_no"),
                kpme_valid_until=_date(b.get("kpme_valid_until")),
                hfr_id=b.get("hfr_id"),
                nabh_cert_no=b.get("nabh_cert_no"),
                nabh_level=b.get("nabh_level"),
                nabh_valid_from=_date(b.get("nabh_valid_from")),
                nabh_valid_until=_date(b.get("nabh_valid_until")),
                beds=b.get("beds"),
            )
        )
    session.flush()
    hospital_of: dict[str, uuid.UUID] = {
        b["key"]: seed_id(b["hospital"]) for b in _load("branches", seed_dir)
    }
    for d in _load("departments", seed_dir):
        session.add(
            m.Department(
                id=seed_id(d["key"]),
                hospital_id=hospital_of[d["branch"]],
                branch_id=seed_id(d["branch"]),
                name=d["name"],
                phone=d.get("phone"),
            )
        )
    session.flush()
    for w in _load("wards", seed_dir):
        session.add(
            m.Ward(
                id=seed_id(w["key"]),
                hospital_id=hospital_of[w["branch"]],
                branch_id=seed_id(w["branch"]),
                department_id=_id(w.get("department")),
                name=w["name"],
                floor=w.get("floor"),
                phone=w["phone"],
            )
        )
    session.flush()


def _seed_staff(session: Session, seed_dir: Path, now: datetime, password_hash: str | None) -> None:
    users = _load("users", seed_dir)
    superintendent = {  # registrations are checked by the branch's medical superintendent
        a["branch"]: u["key"]
        for u in users
        if u.get("designation") == "medical_superintendent"
        for a in u.get("assignments", [])
    }
    group_admin = next((u["key"] for u in users if u.get("designation") == "org_admin"), None)
    for u in users:
        primary = next((a for a in u.get("assignments", []) if a.get("primary")), None)
        session.add(
            m.User(
                id=seed_id(u["key"]),
                hospital_id=seed_id(u["hospital"]),
                title=u.get("title"),
                name=u["name"],
                role=m.Role(u["role"]),
                designation=m.Designation(u["designation"]) if u.get("designation") else None,
                employee_id=u.get("employee_id"),
                phone=u.get("phone"),
                email=u.get("email"),
                password_hash=password_hash,
                primary_branch_id=_id(primary["branch"]) if primary else None,
                qualifications=u.get("qualifications"),
                specialty=u.get("specialty"),
                council=u.get("council"),
                registration_no=u.get("registration_no"),
                registration_year=u.get("registration_year"),
                active=True,
            )
        )
    session.flush()
    for u in users:  # after every user exists: verifier and reports_to point at users
        user = session.get(m.User, seed_id(u["key"]))
        assert user is not None
        primary = next((a for a in u.get("assignments", []) if a.get("primary")), None)
        checked_by = superintendent.get(primary["branch"]) if primary else None
        if checked_by == u["key"]:  # nobody checks their own registration: the group does
            checked_by = group_admin
        if u.get("registration_verified") and checked_by:
            user.registration_verified_at = now - timedelta(days=30)
            user.registration_verified_by_id = seed_id(checked_by)
        for a in u.get("assignments", []):
            session.add(
                m.StaffAssignment(
                    hospital_id=user.hospital_id,
                    user_id=user.id,
                    branch_id=seed_id(a["branch"]),
                    department_id=_id(a.get("department")),
                    ward_id=_id(a.get("ward")),
                    designation=m.Designation(a.get("designation") or u["designation"]),
                    is_primary=bool(a.get("primary")),
                    reports_to_id=_id(a.get("reports_to")),
                    note=a.get("note"),
                )
            )
    session.flush()
    for i in _load("invites", seed_dir):
        token = secrets.token_urlsafe(24)
        session.add(
            m.StaffInvite(
                id=seed_id(i["key"]),
                hospital_id=seed_id(i["hospital"]),
                title=i["title"],
                name=i["name"],
                email=i["email"],
                phone=i["phone"],
                employee_id=i.get("employee_id"),
                designation=m.Designation(i["designation"]),
                branch_id=seed_id(i["branch"]),
                department_id=_id(i.get("department")),
                ward_id=_id(i.get("ward")),
                reports_to_id=_id(i.get("reports_to")),
                council=i.get("council"),
                registration_no=i.get("registration_no"),
                registration_year=i.get("registration_year"),
                qualifications=i.get("qualifications"),
                specialty=i.get("specialty"),
                token_hash=hashlib.sha256(token.encode("utf-8")).hexdigest(),
                demo_token=token,  # fictional person on the demo: the admin page shows the link
                expires_at=now + timedelta(hours=72),
                invited_by_id=seed_id(i["invited_by"]),
                created_at=now - timedelta(hours=2),
            )
        )
    session.flush()


def _seed_discharge(
    session: Session,
    d: dict[str, Any],
    templates: dict[str, dict[str, Any]],
    hospital_of_patient: dict[str, uuid.UUID],
    now: datetime,
) -> None:
    hospital_id = hospital_of_patient[d["patient"]]
    discharge_id = seed_id(d["key"])
    discharged_on = now.date() - timedelta(days=d["discharged_days_ago"])
    approved_at = datetime.combine(discharged_on, time(11, 0), tzinfo=UTC)
    # Approval always comes before the first message, whatever the time of day now is.
    first_message = min(
        (now - timedelta(minutes=msg["minutes_ago"]) for msg in d.get("messages", [])),
        default=approved_at,
    )
    approved_at = min(approved_at, first_message - timedelta(minutes=1))
    template = templates[d["template"]]
    remedies_by_id = {ms["id"]: ms["remedy_en"] for ms in template["minor_symptoms"]}

    session.add(
        m.Discharge(
            id=discharge_id,
            hospital_id=hospital_id,
            patient_id=seed_id(d["patient"]),
            doctor_id=seed_id(d["doctor"]),
            template_id=seed_id(d["template"]),
            template_version=d["template_version"],
            extra_instructions=d["extra_instructions"],
            discharged_on=discharged_on,
            status=m.DischargeStatus(d["status"]),
            approved_at=approved_at,
            created_at=approved_at,
            branch_id=_id(d.get("branch")),
            department_id=_id(d.get("department")),
            ward_id=_id(d.get("ward")),
            ip_number=d.get("ip_number"),
            bed=d.get("bed"),
            admitted_on=(
                now.date() - timedelta(days=d["admitted_days_ago"])
                if "admitted_days_ago" in d
                else None
            ),
            prepared_by_id=_id(d.get("prepared_by")),
        )
    )
    session.flush()

    history: list[tuple[datetime, str, dict[str, Any]]] = [
        (approved_at, "discharge.approved", {"template": template["name"]}),
    ]

    for msg in d.get("messages", []):
        created = now - timedelta(minutes=msg["minutes_ago"])
        session.add(
            m.Message(
                hospital_id=hospital_id,
                discharge_id=discharge_id,
                direction=m.MessageDirection(msg["direction"]),
                kind=m.MessageKind(msg["kind"]),
                text_native=msg.get("text_native"),
                text_en=msg.get("text_en"),
                language=msg["language"],
                created_at=created,
            )
        )
        if msg["direction"] == "to_patient":
            history.append((created, "message.sent", {"kind": msg["kind"]}))

    for r in d.get("reports", []):
        created = now - timedelta(minutes=r["minutes_ago"])
        # Remedies always come from the doctor's template, looked up by minor_id.
        remedies = [
            {"minor_id": s["minor_id"], "remedy_en": remedies_by_id[s["minor_id"]]}
            for s in r.get("suggested_remedies", [])
        ]
        report_id = uuid.uuid4()
        session.add(
            m.Report(
                id=report_id,
                hospital_id=hospital_id,
                discharge_id=discharge_id,
                transcript_native=r["transcript_native"],
                detected_language=r["detected_language"],
                stt_confidence=r.get("stt_confidence"),
                translation_en=r.get("translation_en"),
                report_json=r.get("report_json", {}),
                matched_flag_ids=r.get("matched_flag_ids", []),
                matched_minor_ids=r.get("matched_minor_ids", []),
                suggested_remedies=remedies,
                type=m.ReportType(r["type"]),
                status=m.ReportStatus(r.get("status", "new")),
                confirmed_by_patient=r.get("confirmed_by_patient", False),
                created_at=created,
            )
        )
        history.append((created, "report.confirmed", {"report_id": str(report_id)}))
        if r["type"] == "alert":
            history.append((created, "report.alert", {"report_id": str(report_id)}))

    # Historical audit rows for the timeline. Written directly (not published) so that
    # listeners such as delivery do not re-send seeded messages.
    for created, event_type, payload in sorted(history, key=lambda h: h[0]):
        session.add(
            m.Event(
                hospital_id=hospital_id,
                discharge_id=discharge_id,
                type=event_type,
                payload={**payload, "seeded": True},
                created_at=created,
            )
        )


def seed_if_empty(db: Database, bus: EventBus, staff_password: str | None = None) -> bool:
    """Seed on first start. Returns True if data was inserted. Safe to call repeatedly."""
    with db.session() as session:
        if is_seeded(session):
            return False
        seed(session, staff_password=staff_password)
        bus.publish(session, DomainEvent(type=DEMO_SEEDED, payload=counts(session)))
    return True


DEMO_PASSWORD_MIN = 10


def demo_password(settings: Settings) -> str | None:
    """DEMO_STAFF_PASSWORD, if set and long enough: the made-up staff's shared password."""
    password = settings.demo_staff_password.get_secret_value()
    return password if len(password) >= DEMO_PASSWORD_MIN else None


def give_demo_staff_passwords(
    db: Database, bus: EventBus, password: str | None, seed_dir: Path = SEED_DIR
) -> int:
    """At start: every made-up staff member (from users.json) still without a password gets
    the demo password. Returns how many. Real accounts and changed passwords are untouched."""
    if not password:
        return 0
    ids = [seed_id(u["key"]) for u in _load("users", seed_dir)]
    with db.session() as session:
        users = session.scalars(
            select(m.User).where(m.User.id.in_(ids), m.User.password_hash.is_(None))
        ).all()
        if not users:
            return 0
        hashed = _password_hash(password)
        for user in users:
            user.password_hash = hashed
        hospital_id = users[0].hospital_id
        bus.publish(
            session,
            DomainEvent(
                type=DEMO_PASSWORDS_SET, payload={"staff": len(users)}, hospital_id=hospital_id
            ),
        )
    return len(users)


def reset(db: Database, bus: EventBus, staff_password: str | None = None) -> dict[str, int]:
    """Drop every table, recreate it and reseed. Demo only."""
    db.engine.dispose()
    db.drop_all()
    db.create_all()
    with db.session() as session:
        seed(session, staff_password=staff_password)
        bus.publish(session, DomainEvent(type=DEMO_RESET))
        return counts(session)


# Episodes that are still running; "Simulate next day" moves only these.
RUNNING = (
    m.DischargeStatus.sent,
    m.DischargeStatus.understood,
    m.DischargeStatus.needs_followup,
    m.DischargeStatus.alert,
)


def advance_day(session: Session, bus: EventBus, hospital_id: uuid.UUID) -> list[dict[str, Any]]:
    """Demo "Simulate next day": every running episode is one day further into recovery.

    Moves discharged_on back a day and publishes demo.day_advanced per episode; the reminders
    module listens and sends that day's reminders. Returns one line per patient.
    """
    rows = session.execute(
        select(m.Discharge, m.Patient)
        .join(m.Patient, m.Patient.id == m.Discharge.patient_id)
        .where(m.Discharge.hospital_id == hospital_id, m.Discharge.status.in_(RUNNING))
        .order_by(m.Patient.name)
    ).all()
    today = datetime.now(UTC).date()
    out = []
    for discharge, patient in rows:
        discharge.discharged_on = discharge.discharged_on - timedelta(days=1)
        session.flush()
        day = (today - discharge.discharged_on).days + 1
        event = bus.publish(
            session,
            DomainEvent(
                type=DEMO_DAY_ADVANCED,
                hospital_id=hospital_id,
                discharge_id=discharge.id,
                payload={"recovery_day": day},
            ),
        )
        sent = session.scalar(
            select(func.count())
            .select_from(m.Event)
            .where(
                m.Event.type == REMINDER_DUE,
                m.Event.discharge_id == discharge.id,
                m.Event.created_at >= event.created_at,
            )
        )
        out.append({"patient_name": patient.name, "recovery_day": day, "reminders_sent": sent or 0})
    return out
