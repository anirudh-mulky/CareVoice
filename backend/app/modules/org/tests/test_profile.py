"""My profile and the staff directory: each person sees their own record, their branch, their
team and their colleagues, and never another branch's directory. Also: changing a password."""

from collections.abc import Iterator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.core import ratelimit
from app.main import create_app
from app.modules.demo.service import seed_id
from tests.support import make_settings, sign_in_as

PASSWORD = "demo-staff-password-1"
WHITEFIELD = str(seed_id("branch:whitefield"))


@pytest.fixture
def client(tmp_path: Path) -> Iterator[TestClient]:
    ratelimit.reset()
    with TestClient(create_app(make_settings(tmp_path, demo_staff_password=PASSWORD))) as c:
        yield c


def test_a_consultant_sees_their_record_branch_team_and_boss(client: TestClient) -> None:
    sign_in_as(client, "dr-priya")
    p = client.get("/api/v1/org/me").json()
    assert p["me"]["name"] == "Dr. Priya Raman"
    assert p["me"]["designation_label"] == "Consultant"
    assert p["me"]["employee_id"] == "VH-JYN-1042"
    assert p["me"]["registration_verified_at"] is not None
    assert p["hospital"] == "Vriksha Hospitals"
    assert [b["short_code"] for b in p["branches"]] == ["JYN"]
    branch = p["branches"][0]
    assert branch["emergency_phone"] and branch["address"] and branch["wards"]
    assert {b["short_code"] for b in p["other_branches"]} == {"WFD", "HBL"}
    team = next(t for t in p["teams"] if t["name"] == "Ophthalmology")
    assert team["head"] == "Dr. Meera Iyer"
    people = [x["name"] for x in team["people"]]
    assert people[0] == "Dr. Meera Iyer"  # head first
    assert "Dr. Arjun Shetty" in people and "Dr. Priya Raman" in people
    assert [x["name"] for x in p["reports_to"]] == ["Dr. Meera Iyer"]
    assert [x["name"] for x in p["direct_reports"]] == ["Dr. Arjun Shetty"]


def test_a_nurse_sees_her_ward_as_her_team(client: TestClient) -> None:
    sign_in_as(client, "nurse-anita")
    p = client.get("/api/v1/org/me").json()
    assert [t["kind"] for t in p["teams"]] == ["ward"]
    ward = p["teams"][0]
    assert ward["name"].startswith("Ward 3B") and ward["phone"]
    assert ward["head"] == "Sr. Mary Thomas"


def test_the_directory_is_your_own_branch_only(client: TestClient) -> None:
    sign_in_as(client, "dr-priya")
    people = client.get("/api/v1/org/directory").json()
    assert people and {x["branch"] for x in people} == {"Vriksha Hospitals, Jayanagar"}
    assert any(x["is_me"] for x in people)
    # Dr. Sneha holds a Thursday session at Jayanagar, so she is listed there too.
    assert "Dr. Sneha Bhat" in {x["name"] for x in people}
    res = client.get("/api/v1/org/directory", params={"branch_id": WHITEFIELD})
    assert res.status_code == 403


def test_the_group_admin_sees_every_branch(client: TestClient) -> None:
    sign_in_as(client, "org-kavya")
    people = client.get("/api/v1/org/directory").json()
    assert len({x["branch"] for x in people}) == 3
    whitefield = client.get("/api/v1/org/directory", params={"branch_id": WHITEFIELD}).json()
    assert whitefield and {x["branch"] for x in whitefield} == {"Vriksha Hospitals, Whitefield"}
    assert client.get("/api/v1/org/me").json()["other_branches"] == []


def test_profile_needs_a_signed_in_person(client: TestClient) -> None:
    assert client.get("/api/v1/org/me").status_code == 401
    assert client.get("/api/v1/org/directory").status_code == 401


def test_changing_a_password_signs_out_other_devices(client: TestClient, tmp_path: Path) -> None:
    login = {"login": "VH-JYN-1042", "password": PASSWORD}
    other = TestClient(client.app)
    assert other.post("/api/v1/auth/login", json=login).status_code == 200
    assert client.post("/api/v1/auth/login", json=login).status_code == 200

    wrong = {"current_password": "not-it", "new_password": "a-new-password-1"}
    res = client.post("/api/v1/auth/password", json=wrong)
    assert res.status_code == 400 and res.json()["error"]["code"] == "wrong_password"
    same = {"current_password": PASSWORD, "new_password": PASSWORD}
    assert client.post("/api/v1/auth/password", json=same).status_code == 400

    ok = {"current_password": PASSWORD, "new_password": "a-new-password-1"}
    assert client.post("/api/v1/auth/password", json=ok).status_code == 204
    assert client.get("/api/v1/auth/me").status_code == 200  # this device stays in
    assert other.get("/api/v1/auth/me").status_code == 401  # the other one is signed out
    assert client.post("/api/v1/auth/login", json=login).status_code == 401
    new = {"login": "VH-JYN-1042", "password": "a-new-password-1"}
    assert client.post("/api/v1/auth/login", json=new).status_code == 200
