import uuid

from fastapi import APIRouter, Depends, Request
from sqlalchemy.orm import Session

from app.core.context import current_doctor, require_staff
from app.core.db import get_session
from app.core.patient_access import resolve_token
from app.core.permissions import in_scope
from app.modules.reminders import service
from app.modules.reminders.schemas import (
    Adherence,
    ScheduledReminder,
    TakenResult,
    TodayReminders,
)

patient_router = APIRouter(prefix="/api/v1/patient", tags=["patient"])
staff_router = APIRouter(
    prefix="/api/v1/reminders",
    tags=["reminders"],
    dependencies=[Depends(require_staff), Depends(in_scope)],
)


@patient_router.get("/{token}/reminders/today", response_model=TodayReminders)
def today(token: str, session: Session = Depends(get_session)) -> TodayReminders:
    """Today's reminders for the patient home, in the patient's language."""
    return service.today(session, resolve_token(session, token))


@patient_router.post("/{token}/reminders/{job_id}/taken", response_model=TakenResult)
def taken(
    token: str, job_id: uuid.UUID, request: Request, session: Session = Depends(get_session)
) -> TakenResult:
    """The patient or carer tapped "Taken" on a medicine dose."""
    access = resolve_token(session, token)
    return service.mark_taken(
        session, request.app.state.bus, request.app.state.settings, access, job_id
    )


@staff_router.get("/discharges/{discharge_id}/adherence", response_model=Adherence)
def adherence(discharge_id: uuid.UUID, session: Session = Depends(get_session)) -> Adherence:
    """Doses sent so far and how many the patient marked taken."""
    return service.adherence(session, current_doctor(session).hospital_id, discharge_id)


@staff_router.get("/discharges/{discharge_id}", response_model=list[ScheduledReminder])
def scheduled(
    discharge_id: uuid.UUID, session: Session = Depends(get_session)
) -> list[ScheduledReminder]:
    """Every reminder for one care episode: sent, upcoming or cancelled."""
    return service.scheduled(session, current_doctor(session).hospital_id, discharge_id)
