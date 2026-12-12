"""Create the first doctor account on a real deploy, where sign-up is closed.

    DOCTOR_EMAIL=... DOCTOR_PASSWORD=... DOCTOR_NAME="Dr. ..." python -m app.create_doctor

STAFF_ROLE=nurse creates a nurse account instead (nurses discharge and run teach-back;
remedies, replies and closing care stay with doctors).

On a real hospital deploy, create the group admin first and let them invite everyone else:

    DOCTOR_EMAIL=... DOCTOR_PASSWORD=... DOCTOR_NAME="..." STAFF_DESIGNATION=org_admin \
    BRANCH_CODE=MAIN BRANCH_NAME="Main branch" python -m app.create_doctor

STAFF_DESIGNATION (consultant, medical_superintendent, org_admin ...) places the person at the
branch BRANCH_CODE, which is created if the hospital has none with that code.

Creates the hospital too if the database has none (HOSPITAL_NAME, HOSPITAL_CITY). Running it
again with the same email changes nothing, so it is safe in a start-up script.

A deploy normally needs neither: with ADMIN_EMAIL and ADMIN_PASSWORD set, the app creates the
group admin itself when it starts (ensure_admin below).
"""

import logging
import os
import sys

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core import events
from app.core.config import Settings, get_settings
from app.core.context import hash_password
from app.core.db import Database
from app.core.events import DomainEvent, EventBus
from app.core.models import Branch, Designation, Hospital, Role, StaffAssignment, User
from app.core.permissions import DESIGNATION_ROLE
from app.rules.languages import LANGUAGES

logger = logging.getLogger("carevoice.accounts")
ADMIN_PASSWORD_MIN = 10  # the same rule as an invited person's password


def create_doctor(
    db: Database,
    email: str,
    password: str,
    name: str,
    role: Role = Role.doctor,
    designation: Designation | None = None,
    branch_code: str = "MAIN",
    branch_name: str = "Main branch",
) -> str:
    """Returns "created" or "exists"."""
    email = email.strip().lower()
    if "@" not in email:
        raise ValueError("DOCTOR_EMAIL is not an email address.")
    if len(password) < 8:
        raise ValueError("DOCTOR_PASSWORD needs at least 8 characters.")
    db.create_all()
    db.add_missing_columns()
    with db.session() as session:
        if session.scalars(select(User).where(func.lower(User.email) == email)).first():
            return "exists"
        hospital = session.scalars(select(Hospital).order_by(Hospital.created_at)).first()
        if hospital is None:
            hospital = Hospital(
                name=os.environ.get("HOSPITAL_NAME", "Hospital"),
                city=os.environ.get("HOSPITAL_CITY", ""),
                default_languages=list(LANGUAGES),
            )
            session.add(hospital)
            session.flush()
        user = User(
            hospital_id=hospital.id,
            name=name.strip() or role.value.capitalize(),
            role=DESIGNATION_ROLE[designation] if designation else role,
            designation=designation,
            email=email,
            password_hash=hash_password(password),
            active=True,
        )
        session.add(user)
        session.flush()
        if designation is not None:
            branch = _branch(session, hospital, branch_code, branch_name)
            user.primary_branch_id = branch.id
            session.add(
                StaffAssignment(
                    hospital_id=hospital.id,
                    user_id=user.id,
                    branch_id=branch.id,
                    designation=designation,
                    is_primary=True,
                )
            )
    return "created"


def ensure_admin(db: Database, bus: EventBus, settings: Settings) -> str:
    """At start-up: create the group admin from ADMIN_EMAIL / ADMIN_PASSWORD if no account has
    that email. Returns "created", "exists" or "off". A bad setting is logged, never a crash."""
    email = settings.admin_email.strip().lower()
    password = settings.admin_password.get_secret_value()
    if not email and not password:
        return "off"
    if not email or len(password) < ADMIN_PASSWORD_MIN or "@" not in email:
        logger.error(
            "First admin not created: set ADMIN_EMAIL to an email address and ADMIN_PASSWORD "
            "to at least %s characters.",
            ADMIN_PASSWORD_MIN,
        )
        return "off"
    # create_doctor reads these for a new hospital; an empty value means the default.
    os.environ["HOSPITAL_NAME"] = settings.hospital_name.strip() or "Hospital"
    os.environ["HOSPITAL_CITY"] = settings.hospital_city.strip()
    result = create_doctor(
        db,
        email,
        password,
        settings.admin_name,
        designation=Designation.org_admin,
        branch_code=_admin_branch(db),
    )
    if result == "created":
        with db.session() as session:
            user = session.scalars(select(User).where(func.lower(User.email) == email)).one()
            bus.publish(
                session,
                DomainEvent(
                    type=events.ADMIN_CREATED,
                    payload={"user_id": str(user.id)},  # never the email or the password
                    hospital_id=user.hospital_id,
                ),
            )
        logger.warning("First admin account created; sign in with ADMIN_EMAIL.")
    return result


def _admin_branch(db: Database) -> str:
    """Where the new admin sits: beside an existing group admin, else the first branch, else a
    new "Main branch" (MAIN) in a hospital that has none."""
    with db.session() as session:
        code = session.scalar(
            select(Branch.short_code)
            .join(User, User.primary_branch_id == Branch.id)
            .where(User.designation == Designation.org_admin)
            .limit(1)
        ) or session.scalar(select(Branch.short_code).order_by(Branch.created_at).limit(1))
    return code or "MAIN"


def _branch(session: Session, hospital: Hospital, code: str, name: str) -> Branch:
    code = code.strip().upper()
    if not 2 <= len(code) <= 4 or not code.isalpha():
        raise ValueError("BRANCH_CODE must be 2 to 4 letters, like JYN.")
    branch = session.scalars(
        select(Branch).where(Branch.hospital_id == hospital.id, Branch.short_code == code)
    ).first()
    if branch is None:  # address and phones are filled in later from the admin page
        branch = Branch(
            hospital_id=hospital.id,
            name=name.strip() or code,
            short_code=code,
            address_line="",
            locality="",
            city=hospital.city,
            district="",
            state="",
            pin_code="",
            phone="",
            emergency_phone="",
        )
        session.add(branch)
        session.flush()
    return branch


def main() -> int:
    email = os.environ.get("DOCTOR_EMAIL", "")
    password = os.environ.get("DOCTOR_PASSWORD", "")
    if not email or not password:
        print("Set DOCTOR_EMAIL and DOCTOR_PASSWORD (and DOCTOR_NAME).", file=sys.stderr)
        return 2
    role_name = os.environ.get("STAFF_ROLE", "doctor").strip().lower()
    if role_name not in ("doctor", "nurse"):
        print("STAFF_ROLE must be doctor or nurse.", file=sys.stderr)
        return 2
    raw = os.environ.get("STAFF_DESIGNATION", "").strip().lower()
    if raw and raw not in Designation.__members__:
        print(f"STAFF_DESIGNATION must be one of: {', '.join(Designation)}.", file=sys.stderr)
        return 2
    try:
        result = create_doctor(
            Database(get_settings().database_url),
            email,
            password,
            os.environ.get("DOCTOR_NAME", ""),
            Role(role_name),
            Designation(raw) if raw else None,
            os.environ.get("BRANCH_CODE", "MAIN"),
            os.environ.get("BRANCH_NAME", "Main branch"),
        )
    except ValueError as error:
        print(error, file=sys.stderr)
        return 2
    print(f"{role_name.capitalize()} account {result}: {email.strip().lower()}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
