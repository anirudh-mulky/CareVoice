"""Staff sign-in, as in a hospital: nobody makes their own account.

- An admin (or the branch's medical superintendent) invites a person; the invite link lets them
  set a password once (GET/POST /api/v1/auth/invite/{token}).
- They sign in with their work email or employee ID and password (POST /api/v1/auth/login).
- On the demo deploy only, "Try as" signs in as any seeded person (GET /demo-people, POST /demo).
- Open sign-up (POST /signup) exists only for local development.
"""

import hashlib
import re
from datetime import UTC, datetime
from typing import Literal

from fastapi import APIRouter, Depends, Query, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app.core import permissions
from app.core.context import (
    demo_doctor,
    display_name,
    end_session,
    hash_password,
    is_active,
    staff_from_request,
    staff_of,
    start_session,
    verify_password,
)
from app.core.db import get_session
from app.core.errors import AppError
from app.core.events import PASSWORD_CHANGED, STAFF_JOINED, DomainEvent
from app.core.models import (
    ActorType,
    Branch,
    Department,
    Designation,
    Hospital,
    Role,
    StaffAssignment,
    StaffInvite,
    StaffPushSubscription,
    StaffSession,
    User,
    Ward,
)
from app.core.ratelimit import limit
from app.core.seed_ids import seed_id, seed_people

EMAIL = r"^[^@\s]+@[^@\s]+\.[^@\s]+$"
EMPLOYEE_ID = re.compile(r"^[A-Z]{2}-[A-Z]{2,4}-\d{4}$")


class LoginIn(BaseModel):
    """Work email or employee ID ("VH-JYN-1042") in login; email is the older field name."""

    login: str | None = Field(default=None, min_length=3, max_length=254)
    email: str | None = Field(default=None, max_length=254)
    password: str = Field(min_length=1, max_length=200)


class SignupIn(BaseModel):
    name: str = Field(min_length=2, max_length=200)
    email: str = Field(pattern=EMAIL, max_length=254)
    password: str = Field(min_length=8, max_length=200)


class BranchRef(BaseModel):
    id: str
    name: str
    short_code: str


class Me(BaseModel):
    id: str
    name: str
    role: str
    hospital: str
    demo: bool = False
    title: str | None = None
    designation: str | None = None
    designation_label: str = ""
    employee_id: str | None = None
    branch: BranchRef | None = None  # their primary branch
    department: str | None = None
    ward: str | None = None
    branches: list[BranchRef] = []  # every branch they work at
    views: list[str] = []  # dashboard views, the first is their default
    can: list[str] = []  # actions their designation allows (core/permissions.py)


class AuthOptions(BaseModel):
    demo_login: bool
    signup: bool


def _ref(b: Branch) -> BranchRef:
    return BranchRef(id=str(b.id), name=b.name, short_code=b.short_code)


def _me(session: Session, user_id: object, demo: bool = False) -> Me:
    user = session.get(User, user_id)
    assert user is not None
    staff = staff_of(session, user)
    hospital = session.get(Hospital, user.hospital_id)
    branches = [b for i in sorted(staff.branch_ids) if (b := session.get(Branch, i))]
    branches.sort(key=lambda b: (b.id != staff.primary_branch_id, b.name))
    primary = session.scalars(
        select(StaffAssignment).where(
            StaffAssignment.user_id == user.id, StaffAssignment.is_primary.is_(True)
        )
    ).first()
    department = (
        session.get(Department, primary.department_id)
        if primary and primary.department_id
        else None
    )
    ward = session.get(Ward, primary.ward_id) if primary and primary.ward_id else None
    return Me(
        id=str(user.id),
        name=display_name(user),
        role=user.role.value,
        hospital=hospital.name if hospital else "",
        demo=demo,
        title=user.title,
        designation=user.designation.value if user.designation else None,
        designation_label=permissions.label(staff),
        employee_id=user.employee_id,
        branch=_ref(branches[0]) if branches else None,
        department=department.name if department else None,
        ward=ward.name if ward else None,
        branches=[_ref(b) for b in branches],
        views=list(permissions.views(staff)),
        can=sorted(permissions.actions(staff)),
    )


class DemoPerson(BaseModel):
    key: str
    name: str
    designation_label: str
    where: str  # "Jayanagar · Ophthalmology"
    branch: str  # group header: the branch, or "Head office"


class InviteView(BaseModel):
    name: str
    email: str
    employee_id: str | None
    designation_label: str
    hospital: str
    branch: str
    department: str | None
    ward: str | None
    invited_by: str
    expires_at: datetime


class AcceptIn(BaseModel):
    password: str = Field(min_length=10, max_length=200)


class PasswordIn(BaseModel):
    current_password: str = Field(max_length=200)
    new_password: str = Field(min_length=10, max_length=200)


def find_login(session: Session, login: str) -> User | None:
    """A staff member by work email or employee ID (case does not matter)."""
    value = login.strip()
    if EMPLOYEE_ID.match(value.upper()):
        return session.scalars(select(User).where(User.employee_id == value.upper())).first()
    return session.scalars(select(User).where(func.lower(User.email) == value.lower())).first()


def token_hash(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def open_invite(session: Session, token: str) -> StaffInvite:
    """An invite that can still be used, or 404: unknown, used, revoked or out of date look
    the same, so a guessed token learns nothing."""
    invite = session.scalars(
        select(StaffInvite).where(StaffInvite.token_hash == token_hash(token))
    ).first()
    now = datetime.now(UTC)
    if (
        invite is None
        or invite.accepted_at is not None
        or invite.revoked_at is not None
        or _aware(invite.expires_at) <= now
    ):
        raise AppError(404, "invite_not_found", "This invite link has expired or was already used.")
    return invite


def _aware(value: datetime) -> datetime:
    return value if value.tzinfo else value.replace(tzinfo=UTC)


def accept_invite(session: Session, invite: StaffInvite, password: str) -> User:
    """Turn an invite into an account with its assignment. The registration still waits for a
    person to check it on the council's register (verify_registration)."""
    email = invite.email.lower()
    if session.scalars(select(User).where(func.lower(User.email) == email)).first():
        raise AppError(409, "email_taken", "An account with this email already exists.")
    designation = invite.designation
    user = User(
        hospital_id=invite.hospital_id,
        title=invite.title,
        name=invite.name,
        role=permissions.DESIGNATION_ROLE[designation],
        designation=designation,
        employee_id=invite.employee_id,
        email=email,
        phone=invite.phone,
        password_hash=hash_password(password),
        primary_branch_id=invite.branch_id,
        qualifications=invite.qualifications,
        specialty=invite.specialty,
        council=invite.council,
        registration_no=invite.registration_no,
        registration_year=invite.registration_year,
        active=True,
    )
    session.add(user)
    session.flush()
    session.add(
        StaffAssignment(
            hospital_id=invite.hospital_id,
            user_id=user.id,
            branch_id=invite.branch_id,
            department_id=invite.department_id,
            ward_id=invite.ward_id,
            designation=designation,
            is_primary=True,
            reports_to_id=invite.reports_to_id,
        )
    )
    invite.accepted_at = datetime.now(UTC)
    invite.accepted_user_id = user.id
    invite.demo_token = None
    session.flush()
    return user


class StaffPushKey(BaseModel):
    public_key: str | None = None


class StaffPushKeys(BaseModel):
    p256dh: str = Field(min_length=10, max_length=200)
    auth: str = Field(min_length=8, max_length=100)


class StaffPushIn(BaseModel):
    endpoint: str = Field(pattern=r"^https://", max_length=1000)
    keys: StaffPushKeys


def build_auth_router() -> APIRouter:
    router = APIRouter(prefix="/api/v1/auth", tags=["auth"])

    @router.get("/options", response_model=AuthOptions)
    def options(request: Request) -> AuthOptions:
        s = request.app.state.settings
        return AuthOptions(demo_login=s.demo_endpoints, signup=s.allow_staff_signup)

    @router.get("/me", response_model=Me)
    def me(request: Request, session: Session = Depends(get_session)) -> Me:
        staff = staff_from_request(session, request)
        if staff is None:
            raise AppError(401, "not_signed_in", "Please sign in again.")
        return _me(session, staff.id)

    @router.post("/login", response_model=Me)
    def login(
        body: LoginIn, request: Request, response: Response, session: Session = Depends(get_session)
    ) -> Me:
        limit(request, "login", 10, 300)
        login = body.login or body.email or ""
        user = find_login(session, login) if login else None
        if user is None or not verify_password(body.password, user.password_hash):
            raise AppError(401, "wrong_login", "That login and password don't match.")
        if not is_active(user):
            raise AppError(403, "account_disabled", "This account is switched off. Ask your admin.")
        start_session(session, user, request, response)
        return _me(session, user.id)

    @router.post("/signup", response_model=Me, status_code=201)
    def signup(
        body: SignupIn,
        request: Request,
        response: Response,
        session: Session = Depends(get_session),
    ) -> Me:
        if not request.app.state.settings.allow_staff_signup:
            raise AppError(403, "signup_closed", "Ask your hospital admin for an account.")
        limit(request, "signup", 5, 3600)
        email = body.email.strip().lower()
        if session.scalars(select(User).where(func.lower(User.email) == email)).first():
            raise AppError(409, "email_taken", "An account with this email already exists.")
        hospital = session.scalars(select(Hospital).order_by(Hospital.created_at)).first()
        if hospital is None:
            raise AppError(503, "no_hospital", "No hospital is set up yet.")
        branch = session.scalars(
            select(Branch).where(Branch.hospital_id == hospital.id).order_by(Branch.created_at)
        ).first()
        user = User(  # local development only: a consultant at the first branch
            hospital_id=hospital.id,
            name=body.name.strip(),
            role=Role.doctor,
            designation=Designation.consultant if branch else None,
            email=email,
            password_hash=hash_password(body.password),
            primary_branch_id=branch.id if branch else None,
            active=True,
        )
        session.add(user)
        session.flush()
        if branch is not None:
            session.add(
                StaffAssignment(
                    hospital_id=hospital.id,
                    user_id=user.id,
                    branch_id=branch.id,
                    designation=Designation.consultant,
                    is_primary=True,
                )
            )
            session.flush()
        start_session(session, user, request, response)
        return _me(session, user.id)

    @router.post("/demo", response_model=Me)
    def demo(
        request: Request,
        response: Response,
        role: Literal["doctor", "nurse"] = Query(default="doctor"),
        person: str | None = Query(default=None, pattern=r"^[a-z]+-[a-z]+$"),
        session: Session = Depends(get_session),
    ) -> Me:
        """Demo deploy only: sign in as a seeded person ("Try as"), no password."""
        if not request.app.state.settings.demo_endpoints:
            raise AppError(404, "not_found", "Not found")
        user = demo_doctor(session, Role(role), person)
        start_session(session, user, request, response)
        return _me(session, user.id, demo=True)

    @router.get("/demo-people", response_model=list[DemoPerson])
    def demo_people(request: Request, session: Session = Depends(get_session)) -> list[DemoPerson]:
        """The seeded staff for "Try as", grouped by branch. Demo deploy only."""
        if not request.app.state.settings.demo_endpoints:
            raise AppError(404, "not_found", "Not found")
        out: list[DemoPerson] = []
        for p in seed_people():
            key = str(p["key"]).removeprefix("user:")
            user = session.get(User, seed_id(f"user:{key}"))
            if user is None or not is_active(user):
                continue
            me = _me(session, user.id)
            place = [me.branch.name.split(", ")[-1]] if me.branch else []
            place += [x for x in (me.department, me.ward) if x]
            out.append(
                DemoPerson(
                    key=key,
                    name=me.name,
                    designation_label=me.designation_label,
                    where=" · ".join(place) or me.hospital,
                    branch=me.branch.name.split(", ")[-1] if me.branch else "Head office",
                )
            )
        return out

    @router.get("/invite/{token}", response_model=InviteView)
    def invite(token: str, request: Request, session: Session = Depends(get_session)) -> InviteView:
        """What an invite is for, so the person sees who invited them before setting a password."""
        limit(request, "invite", 30, 300)
        inv = open_invite(session, token)
        branch = session.get(Branch, inv.branch_id)
        department = session.get(Department, inv.department_id) if inv.department_id else None
        ward = session.get(Ward, inv.ward_id) if inv.ward_id else None
        hospital = session.get(Hospital, inv.hospital_id)
        by = session.get(User, inv.invited_by_id)
        return InviteView(
            name=f"{inv.title} {inv.name}",
            email=inv.email,
            employee_id=inv.employee_id,
            designation_label=permissions.DESIGNATION_LABEL[inv.designation],
            hospital=hospital.name if hospital else "",
            branch=branch.name if branch else "",
            department=department.name if department else None,
            ward=ward.name if ward else None,
            invited_by=display_name(by) if by else "",
            expires_at=_aware(inv.expires_at),
        )

    @router.post("/invite/{token}/accept", response_model=Me, status_code=201)
    def accept(
        token: str,
        body: AcceptIn,
        request: Request,
        response: Response,
        session: Session = Depends(get_session),
    ) -> Me:
        """Set a password from an invite; the account is created and signed in."""
        limit(request, "invite_accept", 10, 300)
        invite = open_invite(session, token)
        user = accept_invite(session, invite, body.password)
        request.app.state.bus.publish(
            session,
            DomainEvent(
                type=STAFF_JOINED,
                hospital_id=user.hospital_id,
                actor_type=ActorType.staff,
                actor_id=user.id,
                payload={"invite_id": str(invite.id), "name": display_name(user)},
            ),
        )
        start_session(session, user, request, response)
        return _me(session, user.id)

    @router.post("/password", status_code=204)
    def change_password(
        body: PasswordIn,
        request: Request,
        session: Session = Depends(get_session),
    ) -> Response:
        """Change your own password. Every other device is signed out; this one stays in."""
        limit(request, "password", 10, 300)
        staff = staff_from_request(session, request)
        if staff is None:
            raise AppError(401, "not_signed_in", "Please sign in again.")
        user = session.get(User, staff.id)
        assert user is not None
        if not verify_password(body.current_password, user.password_hash):
            raise AppError(400, "wrong_password", "Your current password is not right.")
        if body.new_password == body.current_password:
            raise AppError(400, "same_password", "Pick a password you have not used here.")
        user.password_hash = hash_password(body.new_password)
        session.execute(
            update(StaffSession)
            .where(StaffSession.user_id == user.id, StaffSession.revoked_at.is_(None))
            .values(revoked_at=datetime.now(UTC))
        )
        request.app.state.bus.publish(
            session,
            DomainEvent(
                type=PASSWORD_CHANGED,
                hospital_id=user.hospital_id,
                actor_type=ActorType.staff,
                actor_id=user.id,
                payload={"name": display_name(user)},
            ),
        )
        out = Response(status_code=204)
        start_session(session, user, request, out)
        return out

    @router.get("/push", response_model=StaffPushKey)
    def push_key(request: Request) -> StaffPushKey:
        """The web push public key for alert notifications; null when web push is off."""
        s = request.app.state.settings
        on = bool(s.vapid_public_key and s.vapid_private_key.get_secret_value())
        return StaffPushKey(public_key=s.vapid_public_key if on else None)

    @router.post("/push", status_code=204)
    def push_subscribe(
        body: StaffPushIn, request: Request, session: Session = Depends(get_session)
    ) -> Response:
        """This doctor's phone or browser gets a push when an alert waits too long."""
        staff = staff_from_request(session, request)
        if staff is None:
            raise AppError(401, "not_signed_in", "Please sign in again.")
        row = session.scalar(
            select(StaffPushSubscription).where(StaffPushSubscription.endpoint == body.endpoint)
        )
        if row is None:
            row = StaffPushSubscription(endpoint=body.endpoint, hospital_id=staff.hospital_id)
            session.add(row)
        row.user_id, row.hospital_id = staff.id, staff.hospital_id
        row.p256dh, row.auth, row.revoked_at = body.keys.p256dh, body.keys.auth, None
        return Response(status_code=204)

    @router.post("/logout", status_code=204)
    def logout(request: Request, session: Session = Depends(get_session)) -> Response:
        staff = staff_from_request(session, request)
        if staff is not None:  # a signed-out doctor's devices stop getting alert pushes
            session.execute(
                update(StaffPushSubscription)
                .where(
                    StaffPushSubscription.user_id == staff.id,
                    StaffPushSubscription.revoked_at.is_(None),
                )
                .values(revoked_at=datetime.now(UTC))
            )
        response = Response(status_code=204)
        end_session(session, request, response)
        return response

    return router
