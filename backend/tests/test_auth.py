"""Staff sign-in, and that no staff route answers without it."""

from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.core import ratelimit
from app.main import create_app
from tests.support import make_settings

PUBLIC_PREFIXES = ("/api/v1/patient/", "/api/v1/auth/", "/api/v1/system/")
PUBLIC_PATHS = {"/api/v1/health", "/api/v1/delivery/demo-links"}
DUMMY_ID = "00000000-0000-0000-0000-000000000000"


def staff_routes(app: object) -> list[tuple[str, str]]:
    """Every API operation from the OpenAPI schema (included routers are listed there)."""
    out = []
    for path, ops in app.openapi()["paths"].items():  # type: ignore[attr-defined]
        if not path.startswith("/api/v1") or path.startswith(PUBLIC_PREFIXES):
            continue
        if path in PUBLIC_PATHS:
            continue
        for part in ("{discharge_id}", "{report_id}", "{template_id}"):
            path = path.replace(part, DUMMY_ID)
        out += [(method.upper(), path) for method in ops]
    return out


def test_every_staff_route_needs_a_signed_in_doctor(anon: TestClient) -> None:
    routes = staff_routes(anon.app)
    assert len(routes) > 20  # the check really covers the staff API
    for method, path in routes:
        res = anon.request(method, path, json={})
        assert res.status_code == 401, f"{method} {path} answered {res.status_code}"


def test_patient_list_is_not_public(anon: TestClient) -> None:
    assert anon.get("/api/v1/discharges").status_code == 401
    assert anon.post("/api/v1/demo/reset").status_code == 401


def test_staff_voice_needs_a_session_and_patient_voice_needs_a_link(anon: TestClient) -> None:
    assert anon.post("/api/v1/voice/transcribe", content=b"x").status_code == 401
    assert (
        anon.post("/api/v1/voice/speak", json={"text": "hi", "language": "en"}).status_code == 401
    )
    assert (
        anon.post("/api/v1/patient/not-a-real-token-123/transcribe", content=b"x").status_code
        == 404
    )


def test_signup_then_login_then_logout(anon: TestClient) -> None:
    body = {"name": "Dr. Anita Rao", "email": "Anita@Example.org", "password": "long-enough-1"}
    res = anon.post("/api/v1/auth/signup", json=body)
    assert res.status_code == 201 and res.json()["name"] == "Dr. Anita Rao"
    assert anon.get("/api/v1/discharges").status_code == 200
    assert anon.post("/api/v1/auth/logout").status_code == 204
    assert anon.get("/api/v1/discharges").status_code == 401

    wrong = anon.post("/api/v1/auth/login", json={"email": "anita@example.org", "password": "nope"})
    assert wrong.status_code == 401
    ok = anon.post(
        "/api/v1/auth/login", json={"email": "anita@example.org", "password": "long-enough-1"}
    )
    assert ok.status_code == 200
    assert anon.get("/api/v1/auth/me").json()["name"] == "Dr. Anita Rao"
    assert anon.post("/api/v1/auth/signup", json=body).status_code == 409


def test_the_password_is_never_stored_in_plain_text(anon: TestClient) -> None:
    from sqlalchemy import select

    from app.core.models import User

    anon.post(
        "/api/v1/auth/signup",
        json={"name": "Dr. B", "email": "b@example.org", "password": "secret-pass-9"},
    )
    with anon.app.state.db.session() as session:  # type: ignore[attr-defined]
        user = session.scalars(select(User).where(User.email == "b@example.org")).one()
        assert user.password_hash and "secret-pass-9" not in user.password_hash


def test_login_is_rate_limited(anon: TestClient) -> None:
    codes = [
        anon.post(
            "/api/v1/auth/login", json={"email": "x@example.org", "password": "bad"}
        ).status_code
        for _ in range(12)
    ]
    assert codes[:10] == [401] * 10 and codes[-1] == 429


def test_a_forged_cookie_is_refused(anon: TestClient) -> None:
    anon.cookies.set("cv_staff", "made-up-token")
    assert anon.get("/api/v1/discharges").status_code == 401


@pytest.mark.parametrize("flag", ["false"])
def test_demo_sign_in_is_off_on_a_real_deploy(tmp_path: Path, flag: str) -> None:
    ratelimit.reset()
    with TestClient(create_app(make_settings(tmp_path, demo_endpoints=flag))) as client:
        assert client.post("/api/v1/auth/demo").status_code == 404
        assert client.get("/api/v1/auth/options").json()["demo_login"] is False


def test_signup_can_be_closed(tmp_path: Path) -> None:
    ratelimit.reset()
    with TestClient(create_app(make_settings(tmp_path, allow_staff_signup=False))) as client:
        body = {"name": "Dr. C", "email": "c@example.org", "password": "long-enough-2"}
        assert client.post("/api/v1/auth/signup", json=body).status_code == 403


def test_reset_keeps_the_doctor_signed_in(client: TestClient) -> None:
    assert client.post("/api/v1/demo/reset").status_code == 200
    assert client.get("/api/v1/discharges").status_code == 200
