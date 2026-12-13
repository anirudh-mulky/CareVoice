"""Phone and one-time code -> the caller's own care link(s).

The phone must be the patient's (or their alternate) or a carer's, as the hospital recorded it,
and the care must be running. Each login issues a new link token: older links keep working.
"""

import hmac
import re
import uuid

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.errors import AppError
from app.core.events import PATIENT_SIGNED_IN, DomainEvent, EventBus
from app.core.models import ActorType, Carer, Discharge, DischargeStatus, Patient
from app.core.patient_access import issue_token, link_path
from app.modules.patient_login.schemas import MyLink

NOT_SET_UP = AppError(
    503,
    "otp_not_set_up",
    "Sign-in by phone is not set up yet. Open the link your hospital sent you.",
)
WRONG = AppError(401, "wrong_code", "That code is not right. Check it and try again.")


def digits(phone: str) -> str:
    """The 10-digit mobile number: "+91 90000 10003" and "9000010003" are the same phone."""
    d = re.sub(r"\D", "", phone)
    return d[-10:] if len(d) >= 10 else ""


def check_phone(phone: str) -> str:
    number = digits(phone)
    if not re.fullmatch(r"[6-9]\d{9}", number):
        raise AppError(422, "bad_phone", "Type your 10-digit mobile number.")
    return number


def request_code(settings: Settings, phone: str) -> bool:
    """True in demo mode (the code is shown on screen). The same answer for every number,
    so nobody learns whether a number is a patient's."""
    check_phone(phone)
    if not settings.demo_endpoints:
        raise NOT_SET_UP
    return True


def _same(stored: str | None, number: str) -> bool:
    return bool(stored) and digits(stored or "") == number


def _running(session: Session, patient_id: uuid.UUID) -> tuple[Discharge | None, bool]:
    """The patient's latest running care episode, and whether they had any (closed) one."""
    rows = list(
        session.scalars(
            select(Discharge)
            .where(Discharge.patient_id == patient_id, Discharge.status != DischargeStatus.draft)
            .order_by(Discharge.discharged_on.desc(), Discharge.created_at.desc())
        )
    )
    running = next((d for d in rows if d.status is not DischargeStatus.closed), None)
    return running, bool(rows)


def verify(
    session: Session, bus: EventBus, settings: Settings, phone: str, code: str
) -> list[MyLink]:
    number = check_phone(phone)
    if not settings.demo_endpoints:
        raise NOT_SET_UP
    if not hmac.compare_digest(code.strip(), settings.demo_patient_otp):
        raise WRONG

    tail = f"%{number[-5:]}"  # stored numbers are formatted: narrow in SQL, match exactly here
    patients = [
        p
        for p in session.scalars(
            select(Patient).where(Patient.phone.like(tail) | Patient.alt_phone.like(tail))
        )
        if _same(p.phone, number) or _same(p.alt_phone, number)
    ]
    carers = [
        c
        for c in session.scalars(select(Carer).where(Carer.phone.like(tail)))
        if _same(c.phone, number)
    ]

    people: list[tuple[ActorType, uuid.UUID, str, Patient, str | None]] = [
        (ActorType.patient, p.id, p.name, p, None) for p in patients
    ]
    for c in carers:
        patient = session.get(Patient, c.patient_id)
        if patient is not None:
            people.append((ActorType.carer, c.id, c.name, patient, c.relation))

    links: list[MyLink] = []
    had_care = False
    for actor, person_id, name, patient, relation in people:
        discharge, any_care = _running(session, patient.id)
        had_care = had_care or any_care
        if discharge is None:
            continue
        token = issue_token(session, discharge, actor, person_id)
        bus.publish(
            session,
            DomainEvent(
                type=PATIENT_SIGNED_IN,
                hospital_id=discharge.hospital_id,
                discharge_id=discharge.id,
                actor_type=actor,
                actor_id=person_id,
                payload={"method": "phone_otp"},
            ),
        )
        links.append(
            MyLink(
                recipient_type=actor,
                name=name,
                patient_name=patient.name,
                relation=relation,
                url=link_path(token),
            )
        )
    if links:
        return links
    if had_care:
        raise AppError(
            410,
            "care_closed",
            "Your care at home has finished. If you are worried, call the hospital.",
        )
    raise AppError(
        404,
        "no_care_found",
        "We could not find care for this number. Use the number you gave the hospital.",
    )
