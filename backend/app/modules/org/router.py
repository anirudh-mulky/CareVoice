import uuid

from fastapi import APIRouter, Depends, Request, Response
from sqlalchemy.orm import Session

from app.core.context import current_doctor, require_staff
from app.core.db import get_session
from app.modules.org import service
from app.modules.org.schemas import (
    Consultant,
    InviteIn,
    InviteOut,
    OrgOut,
    Person,
    Profile,
    StaffOut,
    StaffPatch,
)

router = APIRouter(prefix="/api/v1/org", tags=["org"], dependencies=[Depends(require_staff)])


@router.get("", response_model=OrgOut)
def org(session: Session = Depends(get_session)) -> OrgOut:
    """The hospital group: its branches, their departments and wards."""
    return service.org(session, current_doctor(session))


@router.get("/me", response_model=Profile)
def my_profile(session: Session = Depends(get_session)) -> Profile:
    """The signed-in person's record, their branch, their team and who they report to."""
    return service.profile(session, current_doctor(session))


@router.get("/directory", response_model=list[Person])
def directory(
    branch_id: uuid.UUID | None = None, session: Session = Depends(get_session)
) -> list[Person]:
    """Colleagues at your branches, with work email and phone (the group admin: every branch)."""
    return service.directory(session, current_doctor(session), branch_id)


@router.get("/consultants", response_model=list[Consultant])
def consultants(session: Session = Depends(get_session)) -> list[Consultant]:
    """Treating doctors whose registration is checked (the discharge form's picker)."""
    return service.consultants(session, current_doctor(session))


@router.get("/staff", response_model=list[StaffOut])
def staff(session: Session = Depends(get_session)) -> list[StaffOut]:
    """Staff at the branches this admin or superintendent runs."""
    return service.staff_list(session, current_doctor(session))


@router.post("/staff/{user_id}/verify", response_model=StaffOut)
def verify(
    user_id: uuid.UUID, request: Request, session: Session = Depends(get_session)
) -> StaffOut:
    """Mark a registration checked on the council's register."""
    return service.verify_registration(
        session, request.app.state.bus, current_doctor(session), user_id
    )


@router.patch("/staff/{user_id}", response_model=StaffOut)
def patch_staff(
    user_id: uuid.UUID, body: StaffPatch, request: Request, session: Session = Depends(get_session)
) -> StaffOut:
    """Switch an account off or back on."""
    return service.set_active(
        session, request.app.state.bus, current_doctor(session), user_id, body.active
    )


@router.get("/invites", response_model=list[InviteOut])
def invites(session: Session = Depends(get_session)) -> list[InviteOut]:
    return service.open_invites(session, current_doctor(session))


@router.post("/invites", response_model=InviteOut, status_code=201)
def invite(body: InviteIn, request: Request, session: Session = Depends(get_session)) -> InviteOut:
    """Invite a doctor or nurse. The answer holds the join link once; send it to them."""
    show = bool(request.app.state.settings.demo_endpoints)
    return service.create_invite(
        session, request.app.state.bus, current_doctor(session), body, show_link=show
    )


@router.delete("/invites/{invite_id}", status_code=204)
def revoke(
    invite_id: uuid.UUID, request: Request, session: Session = Depends(get_session)
) -> Response:
    service.revoke_invite(session, request.app.state.bus, current_doctor(session), invite_id)
    return Response(status_code=204)
