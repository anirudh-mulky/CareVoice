"""Create the first doctor account on a real deploy, where sign-up is closed.

    DOCTOR_EMAIL=... DOCTOR_PASSWORD=... DOCTOR_NAME="Dr. ..." python -m app.create_doctor

STAFF_ROLE=nurse creates a nurse account instead (nurses discharge and run teach-back;
remedies, replies and closing care stay with doctors).

Creates the hospital too if the database has none (HOSPITAL_NAME, HOSPITAL_CITY). Running it
again with the same email changes nothing, so it is safe in a start-up script.
"""

import os
import sys

from sqlalchemy import func, select

from app.core.config import get_settings
from app.core.context import hash_password
from app.core.db import Database
from app.core.models import Hospital, Role, User
from app.rules.languages import LANGUAGES


def create_doctor(
    db: Database, email: str, password: str, name: str, role: Role = Role.doctor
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
        session.add(
            User(
                hospital_id=hospital.id,
                name=name.strip() or role.value.capitalize(),
                role=role,
                email=email,
                password_hash=hash_password(password),
            )
        )
    return "created"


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
    try:
        result = create_doctor(
            Database(get_settings().database_url),
            email,
            password,
            os.environ.get("DOCTOR_NAME", ""),
            Role(role_name),
        )
    except ValueError as error:
        print(error, file=sys.stderr)
        return 2
    print(f"{role_name.capitalize()} account {result}: {email.strip().lower()}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
