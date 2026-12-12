import uuid

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.core.context import current_doctor, require_staff
from app.core.db import get_session
from app.core.permissions import in_scope
from app.modules.timeline import service
from app.modules.timeline.schemas import Timeline

router = APIRouter(
    prefix="/api/v1/timeline",
    tags=["timeline"],
    dependencies=[Depends(require_staff), Depends(in_scope)],
)


@router.get("/discharges/{discharge_id}", response_model=Timeline)
def discharge_timeline(
    discharge_id: uuid.UUID, session: Session = Depends(get_session)
) -> Timeline:
    """Every step of one care episode, with times, read-only."""
    return service.timeline(session, current_doctor(session).hospital_id, discharge_id)
