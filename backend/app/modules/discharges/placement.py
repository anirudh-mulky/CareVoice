"""Where a discharge sits in the hospital: branch, department, ward, bed, IP number, the
treating consultant, and the patient's UHID.

Defaults come from the person preparing the discharge (their primary assignment), so a nurse
in Ward 3B never has to pick Ward 3B; a different ward or consultant can be chosen on the card.
"""

import re
import uuid
from datetime import date

from sqlalchemy import Select, func, select
from sqlalchemy.orm import Session

from app.core.context import TREATING, Staff, display_name
from app.core.errors import AppError
from app.core.models import (
    Branch,
    Department,
    Designation,
    Discharge,
    Hospital,
    Patient,
    Role,
    StaffAssignment,
    User,
    Ward,
)
from app.modules.discharges.schemas import DischargeCard, Placement

UHID = re.compile(r"^[A-Z]{2}\d{8}$")
BED = re.compile(r"^[A-Za-z0-9\- ]{1,10}$")


def uhid_prefix(hospital: Hospital) -> str:
    """Two letters from the group's name: "Vriksha Hospitals" -> "VH"."""
    words = [w for w in re.split(r"[^A-Za-z]+", hospital.name) if w]
    letters = "".join(w[0] for w in words[:2]).upper()
    return (letters + "XX")[:2]


def new_uhid(session: Session, hospital_id: uuid.UUID) -> str:
    """The next UHID for the group: one number for life, the same at every branch."""
    hospital = session.get(Hospital, hospital_id)
    assert hospital is not None
    prefix = uhid_prefix(hospital)
    taken = session.scalars(
        select(Patient.uhid).where(
            Patient.hospital_id == hospital_id, Patient.uhid.like(f"{prefix}%")
        )
    )
    highest = max((int(u[2:]) for u in taken if u and UHID.match(u)), default=0)
    return f"{prefix}{highest + 1:08d}"


def check_uhid(value: str) -> str:
    uhid = value.strip().upper()
    if not UHID.match(uhid):
        raise AppError(
            422,
            "unclear_fields",
            "Check the UHID: two letters and eight digits, like VH00412873.",
            {"unclear_fields": ["uhid"]},
        )
    return uhid


def find_by_uhid(session: Session, hospital_id: uuid.UUID, uhid: str) -> Patient | None:
    return session.scalars(
        select(Patient).where(Patient.hospital_id == hospital_id, Patient.uhid == uhid)
    ).first()


def _primary(session: Session, staff: Staff) -> StaffAssignment | None:
    return session.scalars(
        select(StaffAssignment)
        .where(StaffAssignment.user_id == staff.id, StaffAssignment.active.is_(True))
        .order_by(StaffAssignment.is_primary.desc())
    ).first()


def treating_consultant(
    session: Session, staff: Staff, wanted: uuid.UUID | None, department_id: uuid.UUID | None
) -> uuid.UUID:
    """The consultant whose patient this is. A doctor who treats is their own; a nurse or
    coordinator names one (or gets the department's first consultant)."""
    if wanted is not None:
        doctor = session.get(User, wanted)
        if (
            doctor is None
            or doctor.hospital_id != staff.hospital_id
            or doctor.role is not Role.doctor
            or doctor.designation not in TREATING
        ):
            raise AppError(
                422,
                "unclear_fields",
                "Pick the treating consultant from the list.",
                {"unclear_fields": ["consultant_id"]},
            )
        return doctor.id
    if staff.role is Role.doctor and staff.designation in TREATING:
        return staff.id
    query = select(User).where(User.hospital_id == staff.hospital_id, User.role == Role.doctor)
    if department_id is not None:
        in_department = (
            select(StaffAssignment.user_id)
            .where(StaffAssignment.department_id == department_id)
            .scalar_subquery()
        )
        first = _first_treating(session, query.where(User.id.in_(in_department)))
        if first is not None:
            return first
    return _first_treating(session, query) or staff.id


# Without a choice on the card, a consultant before the head of department or a resident.
_PREFERENCE = {Designation.consultant: 0, Designation.hod: 1, Designation.resident: 2, None: 3}


def _first_treating(session: Session, query: Select[User]) -> uuid.UUID | None:
    doctors = [
        u
        for u in session.scalars(query.order_by(User.created_at, User.name))
        if u.designation in TREATING and u.active is not False
    ]
    doctors.sort(key=lambda u: _PREFERENCE.get(u.designation, 3))
    return doctors[0].id if doctors else None


def place(session: Session, staff: Staff, discharge: Discharge, card: DischargeCard) -> None:
    """Fill branch, department, ward, bed, consultant and IP number on a draft."""
    ward = session.get(Ward, card.ward_id) if card.ward_id else None
    if card.ward_id and (ward is None or ward.hospital_id != staff.hospital_id):
        raise AppError(
            422,
            "unclear_fields",
            "Pick the ward from the list.",
            {"unclear_fields": ["ward_id"]},
        )
    if ward is None and discharge.ward_id is None:
        mine = _primary(session, staff)
        if mine is not None:
            discharge.branch_id = mine.branch_id
            discharge.department_id = mine.department_id
            discharge.ward_id = mine.ward_id
    elif ward is not None:
        discharge.branch_id, discharge.department_id, discharge.ward_id = (
            ward.branch_id,
            ward.department_id,
            ward.id,
        )
    if card.bed is not None:
        bed = card.bed.strip()
        if bed and not BED.match(bed):
            raise AppError(
                422,
                "unclear_fields",
                "Check the bed number: up to 10 letters or digits.",
                {"unclear_fields": ["bed"]},
            )
        discharge.bed = bed or None
    if card.admitted_on is not None:
        if card.admitted_on > date.today():
            raise AppError(
                422,
                "unclear_fields",
                "The admission date can't be in the future.",
                {"unclear_fields": ["admitted_on"]},
            )
        discharge.admitted_on = card.admitted_on
    if discharge.prepared_by_id is None:
        discharge.prepared_by_id = staff.id
    discharge.doctor_id = treating_consultant(
        session, staff, card.consultant_id, discharge.department_id
    )
    if discharge.ip_number is None and discharge.branch_id is not None:
        discharge.ip_number = new_ip_number(session, discharge.branch_id, discharge.discharged_on)


def new_ip_number(session: Session, branch_id: uuid.UUID, on: date) -> str:
    """IP-JYN-2612-0381: branch, year and month of the admission, then a running number."""
    branch = session.get(Branch, branch_id)
    assert branch is not None
    stem = f"IP-{branch.short_code}-{on:%y%m}-"
    count = session.scalar(
        select(func.count())
        .select_from(Discharge)
        .where(Discharge.branch_id == branch_id, Discharge.ip_number.like(f"{stem}%"))
    )
    return f"{stem}{(count or 0) + 1:04d}"


def placement(session: Session, discharge: Discharge, patient: Patient) -> Placement:
    branch = session.get(Branch, discharge.branch_id) if discharge.branch_id else None
    department = (
        session.get(Department, discharge.department_id) if discharge.department_id else None
    )
    ward = session.get(Ward, discharge.ward_id) if discharge.ward_id else None
    consultant = session.get(User, discharge.doctor_id)
    prepared = session.get(User, discharge.prepared_by_id) if discharge.prepared_by_id else None
    return Placement(
        uhid=patient.uhid,
        branch=branch.name if branch else None,
        branch_code=branch.short_code if branch else None,
        department=department.name if department else None,
        ward=ward.name if ward else None,
        ward_phone=ward.phone if ward else None,
        bed=discharge.bed,
        ip_number=discharge.ip_number,
        admitted_on=discharge.admitted_on,
        consultant=display_name(consultant) if consultant else None,
        prepared_by=display_name(prepared) if prepared else None,
    )
