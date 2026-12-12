"""Who can see and do what, in one place.

Role is the permission family older checks still use (require_doctor). Designation is what a
person is called in the hospital (consultant, staff nurse ...) and decides:
- the actions they may take (ACTIONS), and
- which discharges they see (views): their own patients, their department, their ward,
  their branch, or the whole hospital group.

People from before the hierarchy have no designation: a doctor acts as a consultant and a
nurse as a staff nurse, both seeing the whole hospital, so nothing breaks for old data.
"""

import uuid
from typing import Literal

from fastapi import Request
from sqlalchemy import ColumnElement, false, or_
from sqlalchemy.orm import Session

from app.core.context import UNVERIFIED, Staff, current_doctor
from app.core.errors import AppError, not_found
from app.core.models import Designation, Discharge, Report, Role

D = Designation
View = Literal["mine", "department", "ward", "branch", "org"]

DESIGNATION_ROLE: dict[Designation, Role] = {
    D.org_admin: Role.admin,
    D.group_medical_director: Role.doctor,
    D.quality_manager: Role.admin,
    D.medical_superintendent: Role.doctor,
    D.nursing_superintendent: Role.nurse,
    D.care_coordinator: Role.coordinator,
    D.front_desk: Role.front_desk,
    D.hod: Role.doctor,
    D.consultant: Role.doctor,
    D.resident: Role.doctor,
    D.nurse_in_charge: Role.nurse,
    D.staff_nurse: Role.nurse,
    D.pharmacist: Role.nurse,
    D.dietitian: Role.nurse,
    D.physiotherapist: Role.nurse,
}

DESIGNATION_LABEL: dict[Designation, str] = {
    D.org_admin: "Group admin",
    D.group_medical_director: "Group medical director",
    D.quality_manager: "Quality manager",
    D.medical_superintendent: "Medical superintendent",
    D.nursing_superintendent: "Nursing superintendent",
    D.care_coordinator: "Care coordinator",
    D.front_desk: "Front desk",
    D.hod: "Head of department",
    D.consultant: "Consultant",
    D.resident: "Resident",
    D.nurse_in_charge: "Nurse in-charge",
    D.staff_nurse: "Staff nurse",
    D.pharmacist: "Clinical pharmacist",
    D.dietitian: "Dietitian",
    D.physiotherapist: "Physiotherapist",
}

# Doctors, nurses and the care coordinator all answer alerts and call families.
_ON_CALL = frozenset({"handle_alert", "call_family", "resend_link"})
_CLINICAL = frozenset({"prepare_discharge", "approve_send"})  # nurses can discharge (spec)
_DOCTOR = frozenset({"reply_remedy_close"})  # still checked by require_doctor()
_TEMPLATES = frozenset({"manage_templates", "verify_translation"})
_STAFF_ADMIN = frozenset({"invite_staff", "verify_registration"})

ACTIONS: dict[Designation, frozenset[str]] = {
    D.org_admin: frozenset({"view_org", "manage_branches"}) | _STAFF_ADMIN,
    D.group_medical_director: frozenset({"view_org"}) | _ON_CALL,
    D.quality_manager: frozenset({"view_org"}),
    D.medical_superintendent: frozenset({"view_branch"}) | _STAFF_ADMIN | _ON_CALL,
    D.nursing_superintendent: frozenset({"view_branch"}) | _ON_CALL,
    D.care_coordinator: frozenset({"view_branch"}) | _ON_CALL,
    D.front_desk: frozenset({"view_branch"}),
    D.hod: frozenset({"view_own", "view_department"}) | _CLINICAL | _DOCTOR | _ON_CALL | _TEMPLATES,
    D.consultant: frozenset({"view_own", "view_department"})
    | _CLINICAL
    | _DOCTOR
    | _ON_CALL
    | _TEMPLATES,
    D.resident: frozenset({"view_department"}) | _CLINICAL | _DOCTOR | _ON_CALL,
    D.nurse_in_charge: frozenset({"view_ward"}) | _CLINICAL | _ON_CALL,
    D.staff_nurse: frozenset({"view_ward"}) | _CLINICAL | _ON_CALL,
    D.pharmacist: frozenset({"view_branch"}),
    D.dietitian: frozenset({"view_branch"}),
    D.physiotherapist: frozenset({"view_branch"}),
}

# The dashboard views each person may pick, the first being their default.
VIEWS: dict[Designation, tuple[View, ...]] = {
    D.org_admin: ("org", "branch"),
    D.group_medical_director: ("org", "branch"),
    D.quality_manager: ("org", "branch"),
    D.medical_superintendent: ("branch",),
    D.nursing_superintendent: ("branch",),
    D.care_coordinator: ("branch",),
    D.front_desk: ("branch",),
    D.hod: ("department", "mine"),
    D.consultant: ("mine", "department"),
    D.resident: ("department", "mine"),
    D.nurse_in_charge: ("ward",),
    D.staff_nurse: ("ward",),
    D.pharmacist: ("branch",),
    D.dietitian: ("branch",),
    D.physiotherapist: ("branch",),
}

LEGACY: dict[Role, Designation] = {
    Role.doctor: D.consultant,
    Role.nurse: D.staff_nurse,
    Role.admin: D.org_admin,
    Role.coordinator: D.care_coordinator,
    Role.front_desk: D.front_desk,
}


def designation_of(staff: Staff) -> Designation:
    return staff.designation or LEGACY[staff.role]


def label(staff: Staff) -> str:
    if staff.designation is None:
        return staff.role.value.replace("_", " ").capitalize()
    return DESIGNATION_LABEL[staff.designation]


def actions(staff: Staff) -> frozenset[str]:
    acts = ACTIONS[designation_of(staff)]
    if staff.designation is None:  # people from before the hierarchy see the whole hospital
        acts = acts | {"view_org"}
    if not staff.verified:  # registration not checked yet: read only
        acts = acts - _CLINICAL - _DOCTOR - _TEMPLATES
    return acts


def can(staff: Staff, action: str) -> bool:
    return action in actions(staff)


def require(staff: Staff, action: str) -> Staff:
    if not can(staff, action):
        if not staff.verified and action in ACTIONS[designation_of(staff)]:
            raise AppError(403, "not_verified", UNVERIFIED)
        raise AppError(403, "not_allowed", "Your role can't do this. Ask the doctor on duty.")
    return staff


def views(staff: Staff) -> tuple[View, ...]:
    if staff.designation is None:
        return ("org",)
    return VIEWS[staff.designation]


def discharge_scope(
    staff: Staff,
    view: View | None = None,
    branch_id: uuid.UUID | None = None,
    department_id: uuid.UUID | None = None,
) -> ColumnElement[bool]:
    """The WHERE clause for the discharges this person sees in a view (default: their own).

    Always within their hospital group. A view they may not use is refused (403); a branch or
    department filter outside their assignments simply matches nothing."""
    allowed = views(staff)
    view = view or allowed[0]
    if view not in allowed:
        raise AppError(403, "view_not_allowed", "This view isn't available for your role.")
    clauses: list[ColumnElement[bool]] = [Discharge.hospital_id == staff.hospital_id]
    if view == "mine":
        clauses.append(or_(Discharge.doctor_id == staff.id, Discharge.prepared_by_id == staff.id))
    elif view == "department":
        clauses.append(_in(Discharge.department_id, staff.department_ids))
    elif view == "ward":
        clauses.append(_in(Discharge.ward_id, staff.ward_ids))
    elif view == "branch" and "org" not in allowed:
        clauses.append(_in(Discharge.branch_id, staff.branch_ids))
    if branch_id is not None:
        clauses.append(Discharge.branch_id == branch_id)
    if department_id is not None:
        clauses.append(Discharge.department_id == department_id)
    out = clauses[0]
    for c in clauses[1:]:
        out = out & c
    return out


def _in(column: object, ids: frozenset[uuid.UUID]) -> ColumnElement[bool]:
    return column.in_(ids) if ids else false()  # type: ignore[attr-defined]


def can_see(staff: Staff, discharge: Discharge) -> bool:
    """Whether this discharge is in any of the person's views (for opening one by id)."""
    if discharge.hospital_id != staff.hospital_id:
        return False
    for view in views(staff):
        if view == "org":
            return True
        if view == "mine" and staff.id in (discharge.doctor_id, discharge.prepared_by_id):
            return True
        if view == "department" and discharge.department_id in staff.department_ids:
            return True
        if view == "ward" and discharge.ward_id in staff.ward_ids:
            return True
        if view == "branch" and discharge.branch_id in staff.branch_ids:
            return True
    return False


def visible_discharge(session: Session, discharge_id: uuid.UUID) -> Discharge:
    """The discharge for the signed-in person, or 404: someone else's patient is "not found",
    never "forbidden", so ids reveal nothing."""
    staff = current_doctor(session)
    discharge = session.get(Discharge, discharge_id)
    if discharge is None or not can_see(staff, discharge):
        raise not_found("Discharge")
    return discharge


def visible(staff: Staff) -> ColumnElement[bool]:
    """Every discharge the person may open, across all their views (reports, counts)."""
    allowed = views(staff)
    if "org" in allowed:
        return discharge_scope(staff, "org")
    out = discharge_scope(staff, allowed[0])
    for view in allowed[1:]:
        out = out | discharge_scope(staff, view)
    return out


def in_scope(request: Request) -> None:
    """Router dependency: a discharge or report id in the path must be one this person may see.
    Out of scope answers 404, the same as an id that doesn't exist."""
    ids = request.path_params
    raw_discharge, raw_report = ids.get("discharge_id"), ids.get("report_id")
    if raw_discharge is None and raw_report is None:
        return
    try:
        discharge_id = uuid.UUID(str(raw_discharge)) if raw_discharge else None
        report_id = uuid.UUID(str(raw_report)) if raw_report else None
    except ValueError:
        return  # the route answers 422 for a malformed id
    with request.app.state.db.session() as session:
        staff = current_doctor(session)
        if report_id is not None:
            report = session.get(Report, report_id)
            if report is None:
                return
            discharge_id = report.discharge_id
        discharge = session.get(Discharge, discharge_id) if discharge_id else None
        if discharge is not None and not can_see(staff, discharge):
            raise not_found("Report" if report_id else "Discharge")
