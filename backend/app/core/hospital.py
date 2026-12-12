"""The hospital's phone number, from the HOSPITAL_PHONE setting.

The number on every "Call hospital" button, on the closed-care screen and in ward
escalations. It comes from the deploy's settings, not the database, so each deploy (demo,
pilot) sets its own and a demo reset never loses it. A number saved on the hospital row is
the fallback.
"""

from sqlalchemy.orm import Session

from app.core.models import Branch, Discharge, Hospital, Ward

_phone = ""


def configure(phone: str) -> None:
    """Called once by create_app with settings.hospital_phone."""
    global _phone
    _phone = phone.strip()


def hospital_phone(hospital: Hospital | None) -> str | None:
    return _phone or (hospital.phone if hospital else None)


def care_contact(session: Session, discharge: Discharge) -> tuple[str, str | None]:
    """Who the patient calls: the ward they were on (its nurse station knows them), else their
    branch, else HOSPITAL_PHONE. Returns the name to show and the number."""
    hospital = session.get(Hospital, discharge.hospital_id)
    branch = session.get(Branch, discharge.branch_id) if discharge.branch_id else None
    ward = session.get(Ward, discharge.ward_id) if discharge.ward_id else None
    name = branch.name if branch else (hospital.name if hospital else "")
    phone = (ward.phone if ward else None) or (branch.phone if branch else None)
    return name, phone or hospital_phone(hospital)
