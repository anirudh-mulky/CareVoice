"""On a deploy that set DEMO_STAFF_PASSWORD, the made-up staff sign in for real (no "Try as"),
even when the database was filled before the password was set."""

from pathlib import Path

from fastapi.testclient import TestClient
from pydantic import SecretStr
from sqlalchemy import select

from app.core import ratelimit
from app.core.models import Event
from app.main import create_app
from tests.support import real_deploy_settings

PASSWORD = "demo-staff-pass-9"  # in this test only


def login(c: TestClient, login: str, password: str) -> int:
    return c.post("/api/v1/auth/login", json={"login": login, "password": password}).status_code


def test_a_filled_live_database_gets_the_demo_password_on_the_next_start(tmp_path: Path) -> None:
    settings = real_deploy_settings(tmp_path)  # demo endpoints off, like the live site
    with TestClient(create_app(settings)) as c:  # first deploy: seeded, nobody can sign in
        assert login(c, "meera.iyer@vrikshahospitals.example", PASSWORD) == 401

    settings.demo_staff_password = SecretStr(PASSWORD)  # set in Railway, redeploy
    with TestClient(create_app(settings)) as c:
        ratelimit.reset()
        assert login(c, "meera.iyer@vrikshahospitals.example", PASSWORD) == 200
        assert c.get("/api/v1/auth/me").json()["designation"] == "hod"
        assert login(c, "VH-HO-0007", PASSWORD) == 200  # by employee ID too
        assert c.get("/api/v1/auth/me").json()["designation"] == "org_admin"
        assert c.post("/api/v1/auth/demo").status_code == 404  # still no "Try as"
        # Someone changes their own password ...
        res = c.post(
            "/api/v1/auth/password",
            json={"current_password": PASSWORD, "new_password": "kavya-own-pass-22"},
        )
        assert res.status_code == 204, res.text
        with c.app.state.db.session() as s:  # type: ignore[attr-defined]
            ev = s.scalars(select(Event).where(Event.type == "staff.demo_passwords_set")).one()
            assert ev.payload == {"staff": 18}

    with TestClient(create_app(settings)) as c:  # ... and keeps it after the next deploy
        ratelimit.reset()
        assert login(c, "VH-HO-0007", PASSWORD) == 401
        assert login(c, "VH-HO-0007", "kavya-own-pass-22") == 200
        with c.app.state.db.session() as s:  # type: ignore[attr-defined]
            n = len(s.scalars(select(Event).where(Event.type == "staff.demo_passwords_set")).all())
            assert n == 1  # nothing left to fill: no second event


def test_a_short_demo_password_is_ignored(tmp_path: Path) -> None:
    settings = real_deploy_settings(tmp_path)
    settings.demo_staff_password = SecretStr("short")
    with TestClient(create_app(settings)) as c:
        assert c.get("/api/v1/health").status_code == 200
        assert login(c, "meera.iyer@vrikshahospitals.example", "short") == 401
