from fastapi import APIRouter, Depends, Request, Response
from sqlalchemy.orm import Session

from app.core.context import current_doctor, demo_doctor, require_staff, start_session
from app.core.db import get_session
from app.modules.demo import service
from app.modules.demo.schemas import AdvancedPatient, AdvanceResult, ResetResult

router = APIRouter(prefix="/api/v1/demo", tags=["demo"], dependencies=[Depends(require_staff)])


@router.post("/reset", response_model=ResetResult)
def reset_demo(request: Request, response: Response) -> ResetResult:
    """Restore the seeded demo data. Signed-in staff only, and only when DEMO_ENDPOINTS=true.

    Every account and session is reseeded too, so the caller is signed in again as the
    demo doctor."""
    settings = request.app.state.settings
    counts = service.reset(
        request.app.state.db, request.app.state.bus, service.demo_password(settings)
    )
    with request.app.state.db.session() as session:
        start_session(session, demo_doctor(session), request, response)
    return ResetResult(counts=counts)


@router.post("/advance-day", response_model=AdvanceResult)
def advance_day(request: Request, session: Session = Depends(get_session)) -> AdvanceResult:
    """Simulate next day: every running care episode moves one day on and that day's
    reminders are sent. Only available when DEMO_ENDPOINTS=true."""
    hospital_id = current_doctor(session).hospital_id
    rows = service.advance_day(session, request.app.state.bus, hospital_id)
    return AdvanceResult(
        patients=[AdvancedPatient(**r) for r in rows],
        reminders_sent=sum(r["reminders_sent"] for r in rows),
    )
