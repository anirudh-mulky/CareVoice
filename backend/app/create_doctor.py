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
"""

import os
import sys

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.context import hash_password
from app.core.db import Database
from app.core.models import Branch, Designation, Hospital, Role, StaffAssignment, User
from app.core.permissions import DESIGNATION_ROLE
from app.rules.languages import LANGUAGES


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
