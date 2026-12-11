"""The hospital's phone number, from the HOSPITAL_PHONE setting.

The number on every "Call hospital" button, on the closed-care screen and in ward
escalations. It comes from the deploy's settings, not the database, so each deploy (demo,
pilot) sets its own and a demo reset never loses it. A number saved on the hospital row is
the fallback.
"""

from app.core.models import Hospital

_phone = ""


def configure(phone: str) -> None:
    """Called once by create_app with settings.hospital_phone."""
    global _phone
    _phone = phone.strip()


def hospital_phone(hospital: Hospital | None) -> str | None:
    return _phone or (hospital.phone if hospital else None)
