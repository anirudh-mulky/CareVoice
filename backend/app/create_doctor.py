"""Create the first doctor account on a real deploy, where sign-up is closed.

    DOCTOR_EMAIL=... DOCTOR_PASSWORD=... DOCTOR_NAME="Dr. ..." python -m app.create_doctor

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


def create_doctor(db: Database, email: str, password: str, name: str) -> str:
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
                default_languages=["en", "kn", "hi", "ta"],
            )
            session.add(hospital)
            session.flush()
        session.add(
            User(
                hospital_id=hospital.id,
                name=name.strip() or "Doctor",
                role=Role.doctor,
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
    try:
        result = create_doctor(
            Database(get_settings().database_url),
            email,
            password,
            os.environ.get("DOCTOR_NAME", "Doctor"),
        )
    except ValueError as error:
        print(error, file=sys.stderr)
        return 2
    print(f"Doctor account {result}: {email.strip().lower()}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
