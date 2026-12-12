import uuid
from datetime import date, datetime

from pydantic import BaseModel, ConfigDict, Field

from app.core.models import Designation


class Schema(BaseModel):
    # Responses always include defaulted fields, so generated TypeScript marks them required.
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)


class WardOut(Schema):
    id: uuid.UUID
    name: str
    floor: str | None
    phone: str
    department_id: uuid.UUID | None


class DepartmentOut(Schema):
    id: uuid.UUID
    name: str
    phone: str | None


class BranchOut(Schema):
    id: uuid.UUID
    name: str
    short_code: str
    address: str
    pin_code: str
    phone: str
    emergency_phone: str
    beds: int | None
    kpme_reg_no: str | None
    kpme_valid_until: date | None
    hfr_id: str | None
    nabh_cert_no: str | None
    nabh_level: str | None
    nabh_valid_until: date | None
    departments: list[DepartmentOut]
    wards: list[WardOut]


class OrgOut(Schema):
    id: uuid.UUID
    name: str
    legal_name: str | None
    branches: list[BranchOut]


class Consultant(Schema):
    """For the discharge form's "Treating consultant" picker."""

    id: uuid.UUID
    name: str
    designation_label: str
    department_ids: list[uuid.UUID]


class Assignment(Schema):
    branch: str
    department: str | None
    ward: str | None
    designation_label: str
    is_primary: bool
    reports_to: str | None
    note: str | None


class StaffOut(Schema):
    id: uuid.UUID
    name: str
    designation: Designation | None
    designation_label: str
    employee_id: str | None
    email: str | None
    phone: str | None
    qualifications: str | None
    council: str | None
    registration_no: str | None
    registration_year: int | None
    registration_verified_at: datetime | None
    registration_verified_by: str | None
    active: bool
    assignments: list[Assignment]


class InviteIn(Schema):
    title: str = Field(pattern=r"^(Dr\.|Sr\.|Mr\.|Ms\.|Mrs\.)$")
    name: str = Field(min_length=2, max_length=100)
    email: str = Field(pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$", max_length=254)
    phone: str = Field(min_length=10, max_length=20)
    employee_id: str | None = Field(default=None, max_length=16)
    designation: Designation
    branch_id: uuid.UUID
    department_id: uuid.UUID | None = None
    ward_id: uuid.UUID | None = None
    reports_to_id: uuid.UUID | None = None
    qualifications: str | None = Field(default=None, max_length=200)
    specialty: str | None = Field(default=None, max_length=100)
    council: str | None = Field(default=None, max_length=100)
    registration_no: str | None = Field(default=None, max_length=20)
    registration_year: int | None = Field(default=None, ge=1950, le=2100)


class InviteOut(Schema):
    id: uuid.UUID
    name: str
    email: str
    designation_label: str
    branch: str
    department: str | None
    ward: str | None
    invited_by: str
    expires_at: datetime
    # The link, shown only on the demo deploy or right after creating it (it can't be read
    # back later: only its hash is stored).
    link: str | None


class StaffPatch(Schema):
    active: bool


class Person(Schema):
    """One line of the staff directory: how colleagues reach each other."""

    id: uuid.UUID
    name: str
    designation_label: str
    employee_id: str | None
    email: str | None
    phone: str | None
    branch: str
    department: str | None
    ward: str | None
    is_me: bool


class Team(Schema):
    """A department or ward the signed-in person belongs to, with who is in it."""

    kind: str  # "department" or "ward"
    name: str
    branch: str
    phone: str | None
    floor: str | None
    head: str | None  # HOD or nurse in-charge
    people: list[Person]


class Profile(Schema):
    """Everything a staff member sees about themselves and where they work."""

    me: StaffOut
    title: str | None
    specialty: str | None
    hpr_id: str | None
    joined_at: datetime
    hospital: str
    legal_name: str | None
    branches: list[BranchOut]  # the branches they work at, full details
    other_branches: list[BranchOut]  # the rest of the group, for referrals
    teams: list[Team]
    reports_to: list[Person]
    direct_reports: list[Person]
