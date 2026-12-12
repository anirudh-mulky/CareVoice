"""The hospital hierarchy: who sees which patients, who may do what, and how staff get an
account (an invite, never open sign-up). Uses the seeded Vriksha Hospitals group."""

import uuid
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from app.core import models as m
from app.core import ratelimit
from app.core.context import Staff
from app.core.permissions import can, can_see, views
from app.main import create_app
from app.modules.demo.service import seed_id
from tests.support import make_settings, sign_in_as

PASSWORD = "demo-staff-password-1"  # DEMO_STAFF_PASSWORD in these tests only

MURUGAN = str(seed_id("discharge:murugan"))  # Jayanagar, Ophthalmology, Ward 3B, Dr. Priya
SUNITA = str(seed_id("discharge:sunita"))  # Jayanagar, OBG, Ward 4A, Dr. Fathima
SHANKAR = str(seed_id("discharge:shankar"))  # Whitefield, Ophthalmology, Dr. Sneha
ROOPA = str(seed_id("discharge:roopa"))  # Hebbal, OBG, Dr. Nandini


@pytest.fixture
def app_client(tmp_path: Path) -> Iterator[TestClient]:
    """Nobody signed in; seeded people can sign in with PASSWORD."""
    ratelimit.reset()
    settings = make_settings(tmp_path, demo_staff_password=PASSWORD)
    with TestClient(create_app(settings)) as client:
        yield client


def names(client: TestClient, **params: str) -> list[str]:
    res = client.get("/api/v1/discharges", params=params)
    assert res.status_code == 200, res.text
    return sorted(d["patient_name"] for d in res.json())


# --- Who sees which patients -------------------------------------------------------------


def test_a_consultant_sees_her_own_patients_then_her_department(client: TestClient) -> None:
    me = client.get("/api/v1/auth/me").json()
    assert me["name"] == "Dr. Priya Raman"
    assert me["designation_label"] == "Consultant"
    assert me["department"] == "Ophthalmology" and me["branch"]["short_code"] == "JYN"
    assert me["views"] == ["mine", "department"]
    assert names(client) == ["Murugan Selvam"]
    assert names(client, view="department") == ["Murugan Selvam"]
    # Not Dr. Fathima's patient, and not other branches.
    assert client.get(f"/api/v1/discharges/{SUNITA}").status_code == 404
    assert client.get(f"/api/v1/discharges/{SHANKAR}").status_code == 404
    res = client.get("/api/v1/discharges", params={"view": "branch"})
    assert res.status_code == 403 and res.json()["error"]["code"] == "view_not_allowed"


def test_a_ward_nurse_sees_her_ward_only(client: TestClient) -> None:
    sign_in_as(client, "nurse-anita")
    assert names(client) == ["Murugan Selvam"]
    assert client.get(f"/api/v1/timeline/discharges/{SUNITA}").status_code == 404
    sign_in_as(client, "nurse-kavitha")  # Ward 4A, post-natal
    assert names(client) == ["Sunita Yadav"]


def test_the_superintendent_sees_his_branch_and_the_group_admin_sees_all(
    client: TestClient,
) -> None:
    sign_in_as(client, "ms-suresh")
    assert names(client) == ["Murugan Selvam", "Sunita Yadav"]
    sign_in_as(client, "ms-anand")  # Whitefield
    assert names(client) == ["Shankar Naik"]
    sign_in_as(client, "org-kavya")
    all_four = ["Murugan Selvam", "Roopa Hegde", "Shankar Naik", "Sunita Yadav"]
    assert names(client) == all_four
    hebbal = client.get("/api/v1/org").json()["branches"][2]["id"]
    assert names(client, view="branch", branch_id=hebbal) == ["Roopa Hegde"]


def test_a_consultant_at_two_branches_sees_both_departments(client: TestClient) -> None:
    sign_in_as(client, "dr-sneha")  # Whitefield, plus a Thursday session at Jayanagar
    assert names(client) == ["Shankar Naik"]
    assert names(client, view="department") == ["Murugan Selvam", "Shankar Naik"]
    assert len(client.get("/api/v1/auth/me").json()["branches"]) == 2


def test_a_report_out_of_scope_is_not_found(client: TestClient) -> None:
    sign_in_as(client, "dr-fathima")
    sunita_report = client.get("/api/v1/reports").json()[0]["id"]
    sign_in_as(client, "dr-priya")
    assert client.get(f"/api/v1/reports/{sunita_report}").status_code == 404
    assert client.get("/api/v1/reports", params={"type": "minor"}).json() == []


def test_people_from_before_the_hierarchy_still_see_the_whole_hospital() -> None:
    legacy = Staff(uuid.uuid4(), uuid.uuid4(), "Dr. Old", m.Role.doctor)
    assert views(legacy) == ("org",)
    assert can(legacy, "approve_send") and can(legacy, "reply_remedy_close")
    d = m.Discharge(hospital_id=legacy.hospital_id, doctor_id=uuid.uuid4())
    assert can_see(legacy, d)


# --- Who may do what -----------------------------------------------------------------------


def test_a_coordinator_handles_alerts_but_does_not_write_discharges(client: TestClient) -> None:
    sign_in_as(client, "cc-rekha")
    card = {"patient_name": "Asha", "age": 40, "template_name": "Cataract surgery"}
    res = client.post("/api/v1/discharges", json=card)
    assert res.status_code == 403 and res.json()["error"]["code"] == "not_allowed"
    res = client.post(
        f"/api/v1/discharges/{MURUGAN}/alert/handled", json={"action": "called_patient"}
    )
    assert res.status_code == 200, res.text


def test_a_superintendent_runs_the_branch_but_does_not_treat(client: TestClient) -> None:
    sign_in_as(client, "ms-suresh")
    res = client.post(f"/api/v1/discharges/{MURUGAN}/close")
    assert res.status_code == 403 and res.json()["error"]["code"] == "doctor_only"


def test_an_unchecked_registration_is_read_only_until_someone_checks_it(
    client: TestClient,
) -> None:
    sign_in_as(client, "res-arjun")
    assert names(client) == ["Murugan Selvam"]  # he can read his department
    card = {"patient_name": "Asha", "age": 40, "template_name": "Cataract surgery"}
    res = client.post("/api/v1/discharges", json=card)
    assert res.status_code == 403 and res.json()["error"]["code"] == "not_verified"
    arjun = str(seed_id("user:res-arjun"))
    assert client.post(f"/api/v1/org/staff/{arjun}/verify").status_code == 403  # not himself

    sign_in_as(client, "ms-suresh")
    checked = client.post(f"/api/v1/org/staff/{arjun}/verify").json()
    assert checked["registration_verified_by"] == "Dr. Suresh Kulkarni"

    sign_in_as(client, "res-arjun")
    assert "approve_send" in client.get("/api/v1/auth/me").json()["can"]
    assert client.post("/api/v1/discharges", json=card).status_code == 201


# --- Escalation goes up the hospital's own structure ---------------------------------------


def test_the_dashboard_says_who_the_alert_went_to(client: TestClient) -> None:
    from app.modules.outcomes.escalation import escalate_due

    app = client.app
    with app.state.db.session() as session:  # type: ignore[attr-defined]
        escalate_due(session, app.state.bus, app.state.settings, datetime.now(UTC))  # type: ignore[attr-defined]
    row = next(d for d in client.get("/api/v1/discharges").json() if d["id"] == MURUGAN)
    assert row["alert_escalated_text"] == (
        "Escalated to Ophthalmology doctors at Jayanagar: Dr. Meera Iyer, Dr. Sneha Bhat"
    )
    assert (row["uhid"], row["ward"], row["bed"]) == ("VH00405519", "Ward 3B, Eye and ENT", "3B-09")


# --- Signing in, as in a hospital ----------------------------------------------------------


def test_staff_sign_in_with_work_email_or_employee_id(app_client: TestClient) -> None:
    by_id = {"login": "vh-jyn-1042", "password": PASSWORD}
    assert app_client.post("/api/v1/auth/login", json=by_id).json()["name"] == "Dr. Priya Raman"
    by_email = {"login": "Priya.Raman@vrikshahospitals.example", "password": PASSWORD}
    assert app_client.post("/api/v1/auth/login", json=by_email).status_code == 200
    wrong = app_client.post("/api/v1/auth/login", json={**by_id, "password": "nope"})
    assert wrong.status_code == 401 and wrong.json()["error"]["code"] == "wrong_login"


def test_staff_never_sign_themselves_up_on_a_deploy(tmp_path: Path) -> None:
    ratelimit.reset()
    settings = make_settings(tmp_path, allow_staff_signup=False, demo_endpoints=False)
    with TestClient(create_app(settings)) as client:
        body = {"name": "Dr. X", "email": "x@vrikshahospitals.example", "password": "long-enough-1"}
        assert client.post("/api/v1/auth/signup", json=body).status_code == 403
        assert client.get("/api/v1/auth/demo-people").status_code == 404


def test_try_as_lists_the_seeded_people_by_branch(client: TestClient) -> None:
    people = client.get("/api/v1/auth/demo-people").json()
    priya = next(p for p in people if p["key"] == "dr-priya")
    assert priya == {
        "key": "dr-priya",
        "name": "Dr. Priya Raman",
        "designation_label": "Consultant",
        "where": "Jayanagar · Ophthalmology",
        "branch": "Jayanagar",
    }
    assert {p["branch"] for p in people} == {"Head office", "Jayanagar", "Whitefield", "Hebbal"}


def invite_body(**extra: object) -> dict[str, object]:
    return {
        "title": "Dr.",
        "name": "Kiran Rao",
        "email": "kiran.rao@vrikshahospitals.example",
        "phone": "090000 01099",
        "employee_id": "vh-jyn-1199",
        "designation": "resident",
        "branch_id": str(seed_id("branch:jayanagar")),
        "department_id": str(seed_id("department:jyn-ophthalmology")),
        "council": "Karnataka Medical Council",
        "registration_no": "999811",
        "registration_year": 2022,
    } | extra


def test_an_invited_doctor_sets_a_password_and_waits_for_the_check(
    app_client: TestClient,
) -> None:
    sign_in_as(app_client, "ms-suresh")
    made = app_client.post("/api/v1/org/invites", json=invite_body())
    assert made.status_code == 201, made.text
    token = made.json()["link"].removeprefix("/join/")
    app_client.post("/api/v1/auth/logout")

    seen = app_client.get(f"/api/v1/auth/invite/{token}").json()
    assert (seen["name"], seen["invited_by"]) == ("Dr. Kiran Rao", "Dr. Suresh Kulkarni")
    short = app_client.post(f"/api/v1/auth/invite/{token}/accept", json={"password": "short"})
    assert short.status_code == 422
    joined = app_client.post(
        f"/api/v1/auth/invite/{token}/accept", json={"password": "a-long-password-1"}
    )
    assert joined.status_code == 201, joined.text
    me = joined.json()
    assert (me["designation_label"], me["department"]) == ("Resident", "Ophthalmology")
    assert "approve_send" not in me["can"]  # registration not checked yet

    # The link works once.
    assert app_client.get(f"/api/v1/auth/invite/{token}").status_code == 404
    app_client.post("/api/v1/auth/logout")
    login = {"login": "VH-JYN-1199", "password": "a-long-password-1"}
    assert app_client.post("/api/v1/auth/login", json=login).status_code == 200

    with app_client.app.state.db.session() as s:  # type: ignore[attr-defined]
        user = s.scalars(select(m.User).where(m.User.employee_id == "VH-JYN-1199")).one()
        assert user.phone == "+919000001099"  # stored in one format
        assert user.registration_verified_at is None
        types = [e.type for e in s.scalars(select(m.Event))]
        assert "staff.invited" in types and "staff.joined" in types


def test_a_superintendent_invites_only_to_his_own_branch(client: TestClient) -> None:
    sign_in_as(client, "ms-suresh")
    whitefield = invite_body(
        branch_id=str(seed_id("branch:whitefield")),
        department_id=str(seed_id("department:wfd-ophthalmology")),
    )
    assert client.post("/api/v1/org/invites", json=whitefield).status_code == 403
    admin = invite_body(designation="org_admin", department_id=None)
    assert client.post("/api/v1/org/invites", json=admin).status_code == 403
    sign_in_as(client, "dr-priya")
    assert client.post("/api/v1/org/invites", json=invite_body()).status_code == 403


def test_invites_check_what_a_hospital_would(client: TestClient) -> None:
    sign_in_as(client, "org-kavya")
    cases = {
        "bad_phone": invite_body(phone="12345 67890"),
        "ward_needed": invite_body(designation="staff_nurse", title="Ms."),
        "registration_needed": invite_body(registration_no=None),
        "bad_employee_id": invite_body(employee_id="1199"),
        "bad_department": invite_body(department_id=str(seed_id("department:hbl-obg"))),
    }
    for code, body in cases.items():
        res = client.post("/api/v1/org/invites", json=body)
        assert res.json()["error"]["code"] == code, (code, res.text)
    taken = invite_body(email="priya.raman@vrikshahospitals.example")
    assert client.post("/api/v1/org/invites", json=taken).status_code == 409


def test_an_old_or_revoked_invite_does_not_work(client: TestClient) -> None:
    sign_in_as(client, "org-kavya")
    token = client.post("/api/v1/org/invites", json=invite_body()).json()["link"][6:]
    invite_id = next(
        i["id"] for i in client.get("/api/v1/org/invites").json() if i["name"] == "Dr. Kiran Rao"
    )
    assert client.delete(f"/api/v1/org/invites/{invite_id}").status_code == 204
    assert client.get(f"/api/v1/auth/invite/{token}").status_code == 404

    seeded = seed_id("invite:jyn-resident")
    with client.app.state.db.session() as s:  # type: ignore[attr-defined]
        invite = s.get(m.StaffInvite, seeded)
        assert invite is not None and invite.demo_token
        old_token = invite.demo_token
        invite.expires_at = datetime.now(UTC) - timedelta(minutes=1)
    assert client.get(f"/api/v1/auth/invite/{old_token}").status_code == 404


def test_switching_an_account_off_ends_its_sessions(app_client: TestClient) -> None:
    nurse = TestClient(app_client.app)
    nurse.post("/api/v1/auth/login", json={"login": "VH-JYN-2066", "password": PASSWORD})
    assert nurse.get("/api/v1/discharges").status_code == 200

    sign_in_as(app_client, "org-kavya")
    anita = str(seed_id("user:nurse-anita"))
    res = app_client.patch(f"/api/v1/org/staff/{anita}", json={"active": False})
    assert res.status_code == 200 and res.json()["active"] is False
    assert nurse.get("/api/v1/discharges").status_code == 401
    again = nurse.post("/api/v1/auth/login", json={"login": "VH-JYN-2066", "password": PASSWORD})
    assert again.status_code == 403 and again.json()["error"]["code"] == "account_disabled"


def test_the_staff_list_follows_the_admins_branches(client: TestClient) -> None:
    sign_in_as(client, "ms-farhan")  # Hebbal
    assert sorted(s["name"] for s in client.get("/api/v1/org/staff").json()) == [
        "Dr. Farhan Ali",
        "Dr. Nandini Kamath",
        "Sr. Shanthi Raj",
    ]
    sign_in_as(client, "org-kavya")
    assert len(client.get("/api/v1/org/staff").json()) == 18
