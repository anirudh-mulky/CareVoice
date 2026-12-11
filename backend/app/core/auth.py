"""Staff sign-in: POST /api/v1/auth/{login,signup,demo,logout}, GET /api/v1/auth/{me,options}."""

from fastapi import APIRouter, Depends, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.context import (
    demo_doctor,
    end_session,
    hash_password,
    staff_from_request,
    start_session,
    verify_password,
)
from app.core.db import get_session
from app.core.errors import AppError
from app.core.models import Hospital, Role, User
from app.core.ratelimit import limit

EMAIL = r"^[^@\s]+@[^@\s]+\.[^@\s]+$"


class LoginIn(BaseModel):
    email: str = Field(pattern=EMAIL, max_length=254)
    password: str = Field(min_length=1, max_length=200)


class SignupIn(BaseModel):
    name: str = Field(min_length=2, max_length=200)
    email: str = Field(pattern=EMAIL, max_length=254)
    password: str = Field(min_length=8, max_length=200)


class Me(BaseModel):
    id: str
    name: str
    role: str
    hospital: str
    demo: bool = False


class AuthOptions(BaseModel):
    demo_login: bool
    signup: bool


def _me(session: Session, user_id: object, demo: bool = False) -> Me:
    user = session.get(User, user_id)
    assert user is not None
    hospital = session.get(Hospital, user.hospital_id)
    return Me(
        id=str(user.id),
        name=user.name,
        role=user.role.value,
        hospital=hospital.name if hospital else "",
        demo=demo,
    )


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
        email = body.email.strip().lower()
        user = session.scalars(select(User).where(func.lower(User.email) == email)).first()
        if user is None or not verify_password(body.password, user.password_hash):
            raise AppError(401, "wrong_login", "That email and password don't match.")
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
        user = User(
            hospital_id=hospital.id,
            name=body.name.strip(),
            role=Role.doctor,
            email=email,
            password_hash=hash_password(body.password),
        )
        session.add(user)
        session.flush()
        start_session(session, user, request, response)
        return _me(session, user.id)

    @router.post("/demo", response_model=Me)
    def demo(request: Request, response: Response, session: Session = Depends(get_session)) -> Me:
        if not request.app.state.settings.demo_endpoints:
            raise AppError(404, "not_found", "Not found")
        user = demo_doctor(session)
        start_session(session, user, request, response)
        return _me(session, user.id, demo=True)

    @router.post("/logout", status_code=204)
    def logout(request: Request, session: Session = Depends(get_session)) -> Response:
        response = Response(status_code=204)
        end_session(session, request, response)
        return response

    return router
