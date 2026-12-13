import uuid

from fastapi import APIRouter, Depends, Header, Request
from sqlalchemy.orm import Session

from app.core.context import current_doctor, require_doctor, require_staff
from app.core.db import get_session
from app.core.models import ActorType, Role
from app.core.permissions import in_scope, require
from app.modules.outcomes import service
from app.modules.outcomes.schemas import (
    ActionResult,
    AlertHandledIn,
    RemedyApproval,
    ReplyIn,
    ReplyPreview,
    ReportActions,
)

# Doctor actions on a confirmed report, and on the care episode.
router = APIRouter(
    prefix="/api/v1", tags=["outcomes"], dependencies=[Depends(require_staff), Depends(in_scope)]
)


@router.get("/reports/{report_id}/actions", response_model=ReportActions)
def report_actions(report_id: uuid.UUID, session: Session = Depends(get_session)) -> ReportActions:
    """Template remedies (with the patient's wording), quick replies, and what was sent."""
    return service.actions(session, current_doctor(session).hospital_id, report_id)


@router.post("/reports/{report_id}/remedy", response_model=ActionResult)
async def approve_remedy(
    report_id: uuid.UUID,
    body: RemedyApproval,
    request: Request,
    session: Session = Depends(get_session),
) -> ActionResult:
    """Send the chosen template remedies, in the patient's language. Never for alerts."""
    staff = require_doctor(current_doctor(session))
    state = request.app.state
    return await service.approve_remedy(
        session, state.bus, state.channels, staff.hospital_id, staff.id, report_id, body.minor_ids
    )


@router.post("/reports/{report_id}/reply/preview", response_model=ReplyPreview)
async def preview_reply(
    report_id: uuid.UUID, body: ReplyIn, request: Request, session: Session = Depends(get_session)
) -> ReplyPreview:
    """What the patient would receive, and whether it could be translated."""
    staff = require_doctor(current_doctor(session))
    return await service.preview_reply(
        session, request.app.state.providers, staff.hospital_id, report_id, body.text
    )


@router.post("/reports/{report_id}/reply", response_model=ActionResult)
async def reply(
    report_id: uuid.UUID,
    body: ReplyIn,
    request: Request,
    idempotency_key: str | None = Header(default=None, max_length=100),
    session: Session = Depends(get_session),
) -> ActionResult:
    """The doctor's reply (typed or dictated), translated to the patient's language."""
    staff = require_doctor(current_doctor(session))
    state = request.app.state
    return await service.reply(
        session,
        state.bus,
        state.providers,
        state.channels,
        staff.hospital_id,
        staff.id,
        report_id,
        body.text,
        idempotency_key,
    )


@router.post("/discharges/{discharge_id}/alert/handled", response_model=ActionResult)
def alert_handled(
    discharge_id: uuid.UUID,
    body: AlertHandledIn,
    request: Request,
    session: Session = Depends(get_session),
) -> ActionResult:
    """The doctor has dealt with the alert, and says what they did (kept for audits)."""
    staff = require(current_doctor(session), "handle_alert")
    return service.handle_alert(
        session,
        request.app.state.bus,
        staff.hospital_id,
        staff.id,
        discharge_id,
        action=body.action,
        note=(body.note or "").strip() or None,
        actor_type={Role.nurse: ActorType.nurse, Role.doctor: ActorType.doctor}.get(
            staff.role, ActorType.staff
        ),
    )


@router.post("/discharges/{discharge_id}/remove", response_model=ActionResult)
def remove_patient(
    discharge_id: uuid.UUID, request: Request, session: Session = Depends(get_session)
) -> ActionResult:
    """Care days over: take the patient off the list and off their own pages. Nothing is
    deleted from the database."""
    staff = require_doctor(current_doctor(session))
    return service.remove_patient(
        session, request.app.state.bus, staff.hospital_id, staff.id, discharge_id
    )


@router.post("/discharges/{discharge_id}/close", response_model=ActionResult)
def close_episode(
    discharge_id: uuid.UUID, request: Request, session: Session = Depends(get_session)
) -> ActionResult:
    """End the care episode; the patient's links stop working."""
    staff = require_doctor(current_doctor(session))
    return service.close_episode(
        session, request.app.state.bus, staff.hospital_id, staff.id, discharge_id
    )
