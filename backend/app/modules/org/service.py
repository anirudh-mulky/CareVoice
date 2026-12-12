"""Staff administration, as a hospital does it: invite, check the registration, switch off.

Who may do it (core/permissions.py): the group admin for every branch, a medical
superintendent for their own branch. Nobody checks their own registration or switches
themselves off."""

import re
import secrets
import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.core import permissions
from app.core.auth import token_hash
from app.core.context import TREATING, Staff, display_name
from app.core.errors import AppError, not_found
from app.core.events import (
    INVITE_REVOKED,
    REGISTRATION_VERIFIED,
    STAFF_INVITED,
    STAFF_UPDATED,
    DomainEvent,
    EventBus,
)
from app.core.models import (
    ActorType,
    Branch,
    Department,
    Designation,
    Hospital,
    Role,
    StaffAssignment,
    StaffInvite,
    StaffSession,
    User,
    Ward,
)
from app.modules.org.schemas import (
    Assignment,
    BranchOut,
    Consultant,
    DepartmentOut,
    InviteIn,
    InviteOut,
    OrgOut,
    Person,
    Profile,
    StaffOut,
    Team,
    WardOut,
)

D = Designation
INVITE_HOURS = 72
EMPLOYEE_ID = re.compile(r"^[A-Z]{2}-[A-Z]{2,4}-\d{4}$")
REGISTRATION = re.compile(r"^[A-Za-z0-9/.\- ]{3,20}$")
# Group roles only the group admin may hand out.
GROUP_LEVEL = {D.org_admin, D.group_medical_director, D.quality_manager, D.medical_superintendent}
NURSES = {D.nurse_in_charge, D.staff_nurse}
CLINICAL = {D.hod, D.consultant, D.resident} | NURSES


def _actor(staff: Staff) -> ActorType:
    return {Role.doctor: ActorType.doctor, Role.nurse: ActorType.nurse}.get(
        staff.role, ActorType.staff
    )


def _publish(session: Session, bus: EventBus, staff: Staff, type_: str, payload: dict) -> None:  # type: ignore[type-arg]
    bus.publish(
        session,
        DomainEvent(
            type=type_,
            hospital_id=staff.hospital_id,
            actor_type=_actor(staff),
            actor_id=staff.id,
            payload=payload,
        ),
    )


def mobile(value: str) -> str:
    """+91 and ten digits: spaces, "+91" and a leading 0 are dropped first."""
    digits = re.sub(r"[\s\-()]", "", value)
    digits = digits.removeprefix("+91").removeprefix("0") if len(digits) > 10 else digits
    if not re.fullmatch(r"[6-9]\d{9}", digits):
        raise AppError(
            422,
            "bad_phone",
            "Check the mobile number: 10 digits, starting with 6, 7, 8 or 9.",
            {"field": "phone"},
        )
    return f"+91{digits}"


def _branches_managed(staff: Staff) -> frozenset[uuid.UUID] | None:
    """None: every branch (the group admin). Otherwise the branches they run."""
    if permissions.designation_of(staff) in (D.org_admin,) or staff.designation is None:
        return None
    return staff.branch_ids


def _may_manage(session: Session, staff: Staff, user: User) -> bool:
    managed = _branches_managed(staff)
    if user.hospital_id != staff.hospital_id:
        return False
    if managed is None:
        return True
    branches = set(
        session.scalars(select(StaffAssignment.branch_id).where(StaffAssignment.user_id == user.id))
    )
    return bool(branches & managed)


# --- Reading the structure ------------------------------------------------------------


def org(session: Session, staff: Staff) -> OrgOut:
    hospital = session.get(Hospital, staff.hospital_id)
    assert hospital is not None
    branches = list(
        session.scalars(
            select(Branch).where(Branch.hospital_id == hospital.id).order_by(Branch.created_at)
        )
    )
    departments = list(session.scalars(select(Department).order_by(Department.name)))
    wards = list(session.scalars(select(Ward).order_by(Ward.name)))
    return OrgOut(
        id=hospital.id,
        name=hospital.name,
        legal_name=hospital.legal_name,
        branches=[
            BranchOut(
                id=b.id,
                name=b.name,
                short_code=b.short_code,
                address=", ".join(x for x in (b.address_line, b.locality, b.city) if x),
                pin_code=b.pin_code,
                phone=b.phone,
                emergency_phone=b.emergency_phone,
                beds=b.beds,
                kpme_reg_no=b.kpme_reg_no,
                kpme_valid_until=b.kpme_valid_until,
                hfr_id=b.hfr_id,
                nabh_cert_no=b.nabh_cert_no,
                nabh_level=b.nabh_level,
                nabh_valid_until=b.nabh_valid_until,
                departments=[
                    DepartmentOut(id=d.id, name=d.name, phone=d.phone)
                    for d in departments
                    if d.branch_id == b.id
                ],
                wards=[
                    WardOut(
                        id=w.id,
                        name=w.name,
                        floor=w.floor,
                        phone=w.phone,
                        department_id=w.department_id,
                    )
                    for w in wards
                    if w.branch_id == b.id
                ],
            )
            for b in branches
        ],
    )


def consultants(session: Session, staff: Staff) -> list[Consultant]:
    """Doctors who treat patients and whose registration is checked."""
    users = session.scalars(
        select(User)
        .where(User.hospital_id == staff.hospital_id, User.role == Role.doctor)
        .order_by(User.name)
    )
    rows = list(session.scalars(select(StaffAssignment)))
    out: list[Consultant] = []
    for u in users:
        if u.designation not in TREATING or u.active is False:
            continue
        if u.registration_no is not None and u.registration_verified_at is None:
            continue
        out.append(
            Consultant(
                id=u.id,
                name=display_name(u),
                designation_label=permissions.DESIGNATION_LABEL[u.designation]
                if u.designation
                else "Doctor",
                department_ids=[
                    a.department_id for a in rows if a.user_id == u.id and a.department_id
                ],
            )
        )
    return out


# --- Staff -------------------------------------------------------------------------------


def staff_list(session: Session, staff: Staff) -> list[StaffOut]:
    _require_admin(staff)
    managed = _branches_managed(staff)
    users = list(
        session.scalars(
            select(User).where(User.hospital_id == staff.hospital_id).order_by(User.name)
        )
    )
    assignments = list(session.scalars(select(StaffAssignment)))
    names = {u.id: display_name(u) for u in users}
    branches = {b.id: b.name for b in session.scalars(select(Branch))}
    departments = {d.id: d.name for d in session.scalars(select(Department))}
    wards = {w.id: w.name for w in session.scalars(select(Ward))}
    out: list[StaffOut] = []
    for u in users:
        mine = [a for a in assignments if a.user_id == u.id]
        if managed is not None and not any(a.branch_id in managed for a in mine):
            continue
        out.append(_staff_out(u, mine, names, branches, departments, wards))
    return out


def _staff_out(
    u: User,
    mine: list[StaffAssignment],
    names: dict[uuid.UUID, str],
    branches: dict[uuid.UUID, str],
    departments: dict[uuid.UUID, str],
    wards: dict[uuid.UUID, str],
) -> StaffOut:
    return StaffOut(
        id=u.id,
        name=display_name(u),
        designation=u.designation,
        designation_label=permissions.DESIGNATION_LABEL[u.designation]
        if u.designation
        else u.role.value.capitalize(),
        employee_id=u.employee_id,
        email=u.email,
        phone=u.phone,
        qualifications=u.qualifications,
        council=u.council,
        registration_no=u.registration_no,
        registration_year=u.registration_year,
        registration_verified_at=u.registration_verified_at,
        registration_verified_by=names.get(u.registration_verified_by_id)
        if u.registration_verified_by_id
        else None,
        active=u.active is not False,
        assignments=[
            Assignment(
                branch=branches.get(a.branch_id, ""),
                department=departments.get(a.department_id) if a.department_id else None,
                ward=wards.get(a.ward_id) if a.ward_id else None,
                designation_label=permissions.DESIGNATION_LABEL[a.designation],
                is_primary=a.is_primary,
                reports_to=names.get(a.reports_to_id) if a.reports_to_id else None,
                note=a.note,
            )
            for a in sorted(mine, key=lambda a: not a.is_primary)
        ],
    )


def _require_admin(staff: Staff) -> None:
    permissions.require(staff, "invite_staff")


def _managed_user(session: Session, staff: Staff, user_id: uuid.UUID) -> User:
    user = session.get(User, user_id)
    if user is None or not _may_manage(session, staff, user):
        raise not_found("Staff member")
    return user


def verify_registration(
    session: Session, bus: EventBus, staff: Staff, user_id: uuid.UUID
) -> StaffOut:
    """A person checked the number on the council's register (the app never "verifies" it)."""
    permissions.require(staff, "verify_registration")
    user = _managed_user(session, staff, user_id)
    if user.id == staff.id:
        raise AppError(403, "not_yourself", "Someone else has to check your registration.")
    if not user.registration_no:
        raise AppError(422, "no_registration", "This person has no registration number to check.")
    if user.registration_verified_at is None:
        user.registration_verified_at = datetime.now(UTC)
        user.registration_verified_by_id = staff.id
        _publish(
            session,
            bus,
            staff,
            REGISTRATION_VERIFIED,
            {"user_id": str(user.id), "name": display_name(user), "council": user.council},
        )
    session.flush()
    return _one(session, staff, user.id)


def set_active(
    session: Session, bus: EventBus, staff: Staff, user_id: uuid.UUID, active: bool
) -> StaffOut:
    """Switch an account off (they leave, or a phone is lost): their sessions end at once."""
    _require_admin(staff)
    user = _managed_user(session, staff, user_id)
    if user.id == staff.id:
        raise AppError(403, "not_yourself", "You can't switch off your own account.")
    if (user.active is not False) != active:
        user.active = active
        if not active:
            session.execute(delete(StaffSession).where(StaffSession.user_id == user.id))
        _publish(
            session,
            bus,
            staff,
            STAFF_UPDATED,
            {"user_id": str(user.id), "name": display_name(user), "active": active},
        )
    session.flush()
    return _one(session, staff, user.id)


def _one(session: Session, staff: Staff, user_id: uuid.UUID) -> StaffOut:
    return next(s for s in staff_list(session, staff) if s.id == user_id)


# --- Invites -----------------------------------------------------------------------------


def _check_invite(session: Session, staff: Staff, body: InviteIn) -> tuple[Branch, str]:
    branch = session.get(Branch, body.branch_id)
    managed = _branches_managed(staff)
    if branch is None or branch.hospital_id != staff.hospital_id:
        raise AppError(422, "bad_branch", "Pick the branch from the list.", {"field": "branch_id"})
    if managed is not None and branch.id not in managed:
        raise AppError(403, "not_your_branch", "You can only invite staff to your own branch.")
    if body.designation in GROUP_LEVEL and managed is not None:
        raise AppError(403, "not_allowed", "Only the group admin can invite this role.")
    department = session.get(Department, body.department_id) if body.department_id else None
    if body.department_id and (department is None or department.branch_id != branch.id):
        raise AppError(422, "bad_department", "That department isn't at this branch.")
    ward = session.get(Ward, body.ward_id) if body.ward_id else None
    if body.ward_id and (ward is None or ward.branch_id != branch.id):
        raise AppError(422, "bad_ward", "That ward isn't at this branch.")
    if body.designation in {D.hod, D.consultant, D.resident} and department is None:
        raise AppError(422, "department_needed", "Pick the doctor's department.")
    if body.designation in NURSES and ward is None:
        raise AppError(422, "ward_needed", "Pick the nurse's ward.")
    if body.designation in CLINICAL:
        if not body.council or not body.registration_no:
            raise AppError(
                422,
                "registration_needed",
                "Doctors and nurses need their council and registration number.",
            )
        if not REGISTRATION.match(body.registration_no.strip()):
            raise AppError(422, "bad_registration", "Check the registration number.")
    email = body.email.strip().lower()
    if session.scalars(select(User).where(func.lower(User.email) == email)).first():
        raise AppError(409, "email_taken", "Someone already has an account with this email.")
    open_invite = session.scalars(
        select(StaffInvite).where(
            func.lower(StaffInvite.email) == email,
            StaffInvite.accepted_at.is_(None),
            StaffInvite.revoked_at.is_(None),
            StaffInvite.expires_at > datetime.now(UTC),
        )
    ).first()
    if open_invite is not None:
        raise AppError(409, "already_invited", "This person already has an open invite.")
    if body.employee_id:
        eid = body.employee_id.strip().upper()
        if not EMPLOYEE_ID.match(eid):
            raise AppError(422, "bad_employee_id", "Check the employee ID, like VH-JYN-1042.")
        if session.scalars(select(User).where(User.employee_id == eid)).first():
            raise AppError(409, "employee_id_taken", "That employee ID is already in use.")
    return branch, email


def create_invite(
    session: Session, bus: EventBus, staff: Staff, body: InviteIn, show_link: bool
) -> InviteOut:
    permissions.require(staff, "invite_staff")
    branch, email = _check_invite(session, staff, body)
    token = secrets.token_urlsafe(32)
    invite = StaffInvite(
        hospital_id=staff.hospital_id,
        title=body.title,
        name=body.name.strip(),
        email=email,
        phone=mobile(body.phone),
        employee_id=body.employee_id.strip().upper() if body.employee_id else None,
        designation=body.designation,
        branch_id=branch.id,
        department_id=body.department_id,
        ward_id=body.ward_id,
        reports_to_id=body.reports_to_id,
        qualifications=body.qualifications,
        specialty=body.specialty,
        council=body.council,
        registration_no=body.registration_no.strip() if body.registration_no else None,
        registration_year=body.registration_year,
        token_hash=token_hash(token),
        demo_token=token if show_link else None,
        expires_at=datetime.now(UTC) + timedelta(hours=INVITE_HOURS),
        invited_by_id=staff.id,
    )
    session.add(invite)
    session.flush()
    _publish(
        session,
        bus,
        staff,
        STAFF_INVITED,
        {"invite_id": str(invite.id), "name": invite.name, "designation": body.designation},
    )
    out = _invite_out(session, invite)
    out.link = f"/join/{token}"  # shown once: only the hash is kept (demo deploys keep it)
    return out


def _invite_out(session: Session, invite: StaffInvite) -> InviteOut:
    branch = session.get(Branch, invite.branch_id)
    department = session.get(Department, invite.department_id) if invite.department_id else None
    ward = session.get(Ward, invite.ward_id) if invite.ward_id else None
    by = session.get(User, invite.invited_by_id)
    expires = invite.expires_at
    return InviteOut(
        id=invite.id,
        name=f"{invite.title} {invite.name}",
        email=invite.email,
        designation_label=permissions.DESIGNATION_LABEL[invite.designation],
        branch=branch.name if branch else "",
        department=department.name if department else None,
        ward=ward.name if ward else None,
        invited_by=display_name(by) if by else "",
        expires_at=expires if expires.tzinfo else expires.replace(tzinfo=UTC),
        link=f"/join/{invite.demo_token}" if invite.demo_token else None,
    )


def open_invites(session: Session, staff: Staff) -> list[InviteOut]:
    _require_admin(staff)
    managed = _branches_managed(staff)
    rows = session.scalars(
        select(StaffInvite)
        .where(
            StaffInvite.hospital_id == staff.hospital_id,
            StaffInvite.accepted_at.is_(None),
            StaffInvite.revoked_at.is_(None),
            StaffInvite.expires_at > datetime.now(UTC),
        )
        .order_by(StaffInvite.created_at.desc())
    )
    return [_invite_out(session, i) for i in rows if managed is None or i.branch_id in managed]


def revoke_invite(session: Session, bus: EventBus, staff: Staff, invite_id: uuid.UUID) -> None:
    _require_admin(staff)
    invite = session.get(StaffInvite, invite_id)
    managed = _branches_managed(staff)
    if (
        invite is None
        or invite.hospital_id != staff.hospital_id
        or (managed is not None and invite.branch_id not in managed)
    ):
        raise not_found("Invite")
    if invite.revoked_at is None and invite.accepted_at is None:
        invite.revoked_at = datetime.now(UTC)
        invite.demo_token = None
        _publish(session, bus, staff, INVITE_REVOKED, {"invite_id": str(invite.id)})
    session.flush()


# --- Profile and directory -----------------------------------------------------------------


def _lookups(
    session: Session, staff: Staff
) -> tuple[
    list[User],
    list[StaffAssignment],
    dict[uuid.UUID, str],
    dict[uuid.UUID, str],
    dict[uuid.UUID, str],
    dict[uuid.UUID, str],
]:
    users = list(
        session.scalars(
            select(User).where(User.hospital_id == staff.hospital_id).order_by(User.name)
        )
    )
    assignments = list(
        session.scalars(
            select(StaffAssignment).where(
                StaffAssignment.hospital_id == staff.hospital_id,
                StaffAssignment.active.is_not(False),
            )
        )
    )
    names = {u.id: display_name(u) for u in users}
    branches = {b.id: b.name for b in session.scalars(select(Branch))}
    departments = {d.id: d.name for d in session.scalars(select(Department))}
    wards = {w.id: w.name for w in session.scalars(select(Ward))}
    return users, assignments, names, branches, departments, wards


def _person(
    u: User,
    a: StaffAssignment | None,
    staff: Staff,
    branches: dict[uuid.UUID, str],
    departments: dict[uuid.UUID, str],
    wards: dict[uuid.UUID, str],
) -> Person:
    label = permissions.DESIGNATION_LABEL.get(a.designation if a else u.designation)  # type: ignore[arg-type]
    return Person(
        id=u.id,
        name=display_name(u),
        designation_label=label or u.role.value.capitalize(),
        employee_id=u.employee_id,
        email=u.email,
        phone=u.phone,
        branch=branches.get(a.branch_id, "") if a and a.branch_id else "Head office",
        department=departments.get(a.department_id) if a and a.department_id else None,
        ward=wards.get(a.ward_id) if a and a.ward_id else None,
        is_me=u.id == staff.id,
    )


def _primary(assignments: list[StaffAssignment], user_id: uuid.UUID) -> StaffAssignment | None:
    mine = [a for a in assignments if a.user_id == user_id]
    return next((a for a in mine if a.is_primary), mine[0] if mine else None)


def _sees_all(staff: Staff) -> bool:
    """Group-level roles, and older accounts with no branch, see every branch."""
    return staff.designation in GROUP_LEVEL - {D.medical_superintendent} or not staff.branch_ids


def directory(session: Session, staff: Staff, branch_id: uuid.UUID | None = None) -> list[Person]:
    """Active colleagues at the branches this person works at (the group admin: every branch),
    one line per branch they work at, so a visiting consultant shows at both."""
    if branch_id is not None and not _sees_all(staff) and branch_id not in staff.branch_ids:
        raise AppError(403, "not_your_branch", "You can only see the directory of your own branch.")
    users, assignments, _, branches, departments, wards = _lookups(session, staff)
    by_id = {u.id: u for u in users if u.active is not False}
    out: list[Person] = []
    for a in assignments:
        u = by_id.get(a.user_id)
        if u is None:
            continue
        if branch_id is not None and a.branch_id != branch_id:
            continue
        if branch_id is None and not _sees_all(staff) and a.branch_id not in staff.branch_ids:
            continue
        out.append(_person(u, a, staff, branches, departments, wards))
    out.sort(key=lambda p: (p.branch, p.department or p.ward or "~", p.name))
    return out


def profile(session: Session, staff: Staff) -> Profile:
    users, assignments, names, branches, departments, wards = _lookups(session, staff)
    me = next(u for u in users if u.id == staff.id)
    mine = [a for a in assignments if a.user_id == me.id]
    by_id = {u.id: u for u in users if u.active is not False}
    structure = org(session, staff)
    my_branch_ids = {a.branch_id for a in mine if a.branch_id}
    all_branches = _sees_all(staff)

    # Teams: each department and ward I am assigned to, with its people and head.
    teams: list[Team] = []
    dept_rows = {d.id: d for d in session.scalars(select(Department))}
    ward_rows = {w.id: w for w in session.scalars(select(Ward))}
    seen: set[tuple[str, uuid.UUID]] = set()
    for a in sorted(mine, key=lambda a: not a.is_primary):
        for kind, unit_id in (("ward", a.ward_id), ("department", a.department_id)):
            if unit_id is None or (kind, unit_id) in seen:
                continue
            if kind == "department" and a.ward_id is not None:
                continue  # a nurse's team is the ward, not the whole department
            seen.add((kind, unit_id))
            members = [
                x
                for x in assignments
                if (x.ward_id if kind == "ward" else x.department_id) == unit_id
            ]
            heads = {D.hod} if kind == "department" else {D.nurse_in_charge}
            head = next(
                (
                    names[x.user_id]
                    for x in members
                    if x.designation in heads and x.user_id in by_id
                ),
                None,
            )
            people = [
                _person(by_id[x.user_id], x, staff, branches, departments, wards)
                for x in members
                if x.user_id in by_id
            ]
            people.sort(key=lambda p: (SENIOR.get(p.designation_label, 9), p.name))
            if kind == "ward":
                w = ward_rows[unit_id]
                teams.append(
                    Team(
                        kind=kind,
                        name=w.name,
                        branch=branches.get(w.branch_id, ""),
                        phone=w.phone,
                        floor=w.floor,
                        head=head,
                        people=people,
                    )
                )
            else:
                d = dept_rows[unit_id]
                teams.append(
                    Team(
                        kind=kind,
                        name=d.name,
                        branch=branches.get(d.branch_id, ""),
                        phone=d.phone,
                        floor=None,
                        head=head,
                        people=people,
                    )
                )

    boss_ids = {a.reports_to_id for a in mine if a.reports_to_id}
    reports_to = [
        _person(by_id[i], _primary(assignments, i), staff, branches, departments, wards)
        for i in boss_ids
        if i in by_id
    ]
    direct = [
        _person(by_id[a.user_id], a, staff, branches, departments, wards)
        for a in assignments
        if a.reports_to_id == me.id and a.user_id in by_id
    ]
    return Profile(
        me=_staff_out(me, mine, names, branches, departments, wards),
        title=me.title,
        specialty=me.specialty,
        hpr_id=me.hpr_id,
        joined_at=me.created_at,
        hospital=structure.name,
        legal_name=structure.legal_name,
        branches=[b for b in structure.branches if all_branches or b.id in my_branch_ids],
        other_branches=[
            b for b in structure.branches if not all_branches and b.id not in my_branch_ids
        ],
        teams=teams,
        reports_to=sorted(reports_to, key=lambda p: p.name),
        direct_reports=sorted(direct, key=lambda p: p.name),
    )


SENIOR = {
    "Head of department": 0,
    "Nurse in-charge": 0,
    "Consultant": 1,
    "Resident": 2,
    "Staff nurse": 2,
}
