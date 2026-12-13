from pathlib import Path
from typing import Any

from fastapi.testclient import TestClient

from app.core import ratelimit
from app.main import create_app
from tests.support import real_deploy_settings

LOGIN = "/api/v1/patient-login"


def login(client: TestClient, phone: str, code: str = "123456") -> Any:
    return client.post(f"{LOGIN}/verify", json={"phone": phone, "code": code})


def test_a_patient_gets_only_their_own_link(anon: TestClient) -> None:
    assert anon.post(f"{LOGIN}/code", json={"phone": "9000010003"}).json() == {
        "sent": True,
        "demo": True,
    }
    res = login(anon, "+91 90000 10003")
    assert res.status_code == 200, res.text
    links = res.json()
    assert [(x["recipient_type"], x["patient_name"]) for x in links] == [
        ("patient", "Murugan Selvam")
    ]
    token = links[0]["url"].removeprefix("/p/")
    assert anon.get(f"/api/v1/patient/{token}").json()["patient_name"] == "Murugan Selvam"
    records = anon.get(f"/api/v1/patient/{token}/records").json()
    assert records["patient_name"] == "Murugan Selvam"


def test_a_carer_signs_in_as_the_carer(anon: TestClient) -> None:
    links = login(anon, "9000020003").json()
    assert [(x["recipient_type"], x["name"]) for x in links] == [("carer", "Lakshmi Selvam")]


def test_a_wrong_code_or_unknown_number_gets_nothing(anon: TestClient) -> None:
    assert login(anon, "9000010003", "000000").status_code == 401
    assert login(anon, "9876543210").status_code == 404
    assert login(anon, "12345").status_code == 422


def test_guessing_codes_is_rate_limited(anon: TestClient) -> None:
    for _ in range(10):
        login(anon, "9000010003", "111111")
    assert login(anon, "9000010003").status_code == 429


def test_a_real_deploy_says_it_is_not_set_up(tmp_path: Path) -> None:
    ratelimit.reset()
    with TestClient(create_app(real_deploy_settings(tmp_path))) as client:
        res = client.post(f"{LOGIN}/code", json={"phone": "9000010003"})
        assert res.status_code == 503 and res.json()["error"]["code"] == "otp_not_set_up"
        assert login(client, "9000010003").status_code == 503


def test_a_doctor_cannot_open_another_doctors_patient(client: TestClient) -> None:
    mine = client.get("/api/v1/discharges").json()
    assert [d["patient_name"] for d in mine] == ["Murugan Selvam"]
    client.post("/api/v1/auth/demo?person=dr-fathima").raise_for_status()
    assert client.get(f"/api/v1/discharges/{mine[0]['id']}").status_code == 404
    assert client.get(f"/api/v1/records/discharges/{mine[0]['id']}").status_code == 404
