"""Who is acting.

Staff sign in (email and password, or the demo doctor while demo endpoints are on) and get
an HTTP-only session cookie. Every staff router depends on require_staff, which checks the
cookie and remembers the signed-in person for the rest of the request; current_doctor()
then returns that person, or 401 when nobody is signed in. Patients never sign in: their
link token is the key (core/patient_access.py).
"""

import hashlib
import hmac
import secrets
import uuid
from contextvars import ContextVar
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta

from fastapi import Request, Response
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.core.models import Designation, Role, StaffAssignment, StaffSession, User
from app.core.seed_ids import seed_id

COOKIE = "cv_staff"
SESSION_HOURS = 12


@dataclass(frozen=True)
class Staff:
    id: uuid.UUID
    hospital_id: uuid.UUID
    name: str
    role: Role
    # Where they work (staff_assignments). None/empty for people from before the hierarchy.
    designation: Designation | None = None
    branch_ids: frozenset[uuid.UUID] = field(default_factory=frozenset)
    department_ids: frozenset[uuid.UUID] = field(default_factory=frozenset)
    ward_ids: frozenset[uuid.UUID] = field(default_factory=frozenset)
    primary_branch_id: uuid.UUID | None = None
    # Their council registration was checked by a person. Until then a doctor or nurse can
    # sign in and read, but not send a discharge or make clinical decisions.
    verified: bool = True


_current: ContextVar[Staff | None] = ContextVar("carevoice_staff", default=None)


# ---- passwords (stdlib scrypt, no extra dependency) ----

_N, _R, _P = 2**14, 8, 1


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    digest = hashlib.scrypt(password.encode("utf-8"), salt=salt, n=_N, r=_R, p=_P, dklen=32)
    return f"scrypt${salt.hex()}${digest.hex()}"


def verify_password(password: str, stored: str | None) -> bool:
    if not stored or not stored.startswith("scrypt$"):
        return False
    try:
        _, salt_hex, digest_hex = stored.split("$")
        digest = hashlib.scrypt(
            password.encode("utf-8"), salt=bytes.fromhex(salt_hex), n=_N, r=_R, p=_P, dklen=32
        )
    except ValueError:
        return False
    return hmac.compare_digest(digest.hex(), digest_hex)


# ---- sessions ----


def _hash(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def _aware(value: datetime) -> datetime:
    return value if value.tzinfo else value.replace(tzinfo=UTC)


def display_name(user: User) -> str:
    """ "Dr. Priya Raman": the title and the name, as the hospital writes it."""
    return f"{user.title} {user.name}" if user.title else user.name


def staff_of(session: Session, user: User) -> Staff:
    rows = list(
        session.scalars(
            select(StaffAssignment).where(
                StaffAssignment.user_id == user.id, StaffAssignment.active.is_(True)
            )
        )
    )
    primary = next((a.branch_id for a in rows if a.is_primary), None)
    return Staff(
        user.id,
        user.hospital_id,
        display_name(user),
        user.role,
        designation=user.designation,
        branch_ids=frozenset(a.branch_id for a in rows),
        department_ids=frozenset(a.department_id for a in rows if a.department_id),
        ward_ids=frozenset(a.ward_id for a in rows if a.ward_id),
        primary_branch_id=user.primary_branch_id or primary,
        verified=user.registration_no is None or user.registration_verified_at is not None,
    )


def is_active(user: User) -> bool:
    return user.active is not False  # None on rows from before the column: active


def start_session(session: Session, user: User, request: Request, response: Response) -> Staff:
    token = secrets.token_urlsafe(32)
    session.add(
        StaffSession(
            hospital_id=user.hospital_id,
            user_id=user.id,
            token_hash=_hash(token),
            expires_at=datetime.now(UTC) + timedelta(hours=SESSION_HOURS),
        )
    )
    session.flush()
    secure = request.url.scheme == "https" or request.headers.get("x-forwarded-proto") == "https"
    response.set_cookie(
        COOKIE,
        token,
        max_age=SESSION_HOURS * 3600,
        httponly=True,
        samesite="lax",
        secure=secure,
        path="/",
    )
    return staff_of(session, user)


def end_session(session: Session, request: Request, response: Response) -> None:
    token = request.cookies.get(COOKIE)
    if token:
        session.execute(
            update(StaffSession)
            .where(StaffSession.token_hash == _hash(token), StaffSession.revoked_at.is_(None))
            .values(revoked_at=datetime.now(UTC))
        )
    response.delete_cookie(COOKIE, path="/")


def staff_from_request(session: Session, request: Request) -> Staff | None:
    token = request.cookies.get(COOKIE)
    if not token or len(token) > 128:
        return None
    row = session.scalar(select(StaffSession).where(StaffSession.token_hash == _hash(token)))
    if row is None or row.revoked_at is not None or _aware(row.expires_at) < datetime.now(UTC):
        return None
    user = session.get(User, row.user_id)
    # A deactivated account loses access at once, even with a session cookie.
    return staff_of(session, user) if user is not None and is_active(user) else None


async def require_staff(request: Request) -> Staff:
    """Router dependency for every staff route: 401 unless a staff member is signed in.

    Async on purpose: it runs in the request's own task, so the person it sets is visible to
    the endpoint (sync endpoints run in a thread that copies this context).
    """
    with request.app.state.db.session() as session:
        staff = staff_from_request(session, request)
    if staff is None:
        raise AppError(401, "not_signed_in", "Please sign in again.")
    _current.set(staff)
    request.state.staff = staff
    return staff


def current_doctor(session: Session) -> Staff:
    """The signed-in staff member for this request (set by require_staff)."""
    staff = _current.get()
    if staff is None:
        raise AppError(401, "not_signed_in", "Please sign in again.")
    return staff


def require_doctor(staff: Staff) -> Staff:
    """Clinical decisions (a remedy, a reply, closing care) stay with doctors; nurses discharge,
    check teach-back and handle alerts."""
    if staff.role is not Role.doctor or staff.designation not in TREATING:
        raise AppError(403, "doctor_only", "Only a doctor can do this. Ask the doctor on duty.")
    if not staff.verified:
        raise AppError(403, "not_verified", UNVERIFIED)
    return staff


UNVERIFIED = (
    "Your registration hasn't been checked yet. Ask your medical superintendent to check it."
)


# Doctors who treat patients (and so reply, give remedies, close care). A superintendent is a
# doctor by role but runs the branch; None is a doctor from before the hierarchy.
TREATING = (None, Designation.hod, Designation.consultant, Designation.resident)


DEMO_PEOPLE = {Role.doctor: "dr-priya", Role.nurse: "nurse-anita"}


def demo_doctor(session: Session, role: Role = Role.doctor, person: str | None = None) -> User:
    """A seeded person by key ("dr-priya"), or the demo doctor or nurse."""
    key = person or DEMO_PEOPLE.get(role)
    user = session.get(User, seed_id(f"user:{key}")) if key else None
    if user is None and person is None:  # data seeded some other way: first by role
        user = session.scalars(
            select(User).where(User.role == role).order_by(User.created_at, User.name)
        ).first()
    if user is None:
        raise AppError(503, "no_staff", f"No {role.value} is set up. Reset the demo data.")
    return user
