from pathlib import Path

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.core.events import EventBus
from app.core.modules import load_modules
from app.main import create_app
from tests.support import make_settings


def test_unbuilt_modules_are_skipped_not_fatal() -> None:
    app = FastAPI()
    app.state.settings = make_settings(Path("/tmp"))
    app.state.startup_hooks = []
    loaded = load_modules(app, EventBus(), ["sms_alerts", "does_not_exist", "demo"])
    assert loaded == ["demo"]
    assert app.state.modules == ["demo"]


def test_default_config_loads_demo_module(client: TestClient) -> None:
    assert "demo" in client.app.state.modules  # type: ignore[attr-defined]


def test_removing_a_module_from_the_list_turns_it_off(tmp_path: Path) -> None:
    app = create_app(make_settings(tmp_path, enabled_modules="templates"))
    with TestClient(app) as client:
        assert client.app.state.modules == ["templates"]  # type: ignore[attr-defined]
        assert client.post("/api/v1/demo/reset").status_code == 404
        assert client.post("/api/v1/discharges", json={}).status_code == 404


def test_old_database_is_upgraded_in_place_without_losing_data(tmp_path: Path) -> None:
    from sqlalchemy import inspect, text

    from app.core.db import Database

    settings = make_settings(tmp_path)
    with TestClient(create_app(settings)):
        pass  # seed demo data
    old = Database(settings.database_url)
    with old.engine.begin() as conn:
        before = conn.execute(text("SELECT count(*) FROM discharges")).scalar_one()
        conn.execute(text("ALTER TABLE users DROP COLUMN password_hash"))
    old.engine.dispose()
    with TestClient(create_app(settings)) as client:
        client.post("/api/v1/auth/demo?person=org-kavya").raise_for_status()  # sees every branch
        assert len(client.get("/api/v1/discharges").json()) == before
    engine = Database(settings.database_url).engine
    assert "password_hash" in {c["name"] for c in inspect(engine).get_columns("users")}
    engine.dispose()


def test_a_change_that_needs_a_migration_stops_startup_and_keeps_the_data(tmp_path: Path) -> None:
    from sqlalchemy import text

    from app.core.db import Database

    settings = make_settings(tmp_path)
    with TestClient(create_app(settings)):
        pass
    old = Database(settings.database_url)
    with old.engine.begin() as conn:
        before = conn.execute(text("SELECT count(*) FROM hospitals")).scalar_one()
        conn.execute(text("ALTER TABLE hospitals DROP COLUMN city"))  # NOT NULL: can't be added
    with pytest.raises(RuntimeError, match="out of date"), TestClient(create_app(settings)):
        pass
    with old.engine.begin() as conn:
        assert conn.execute(text("SELECT count(*) FROM hospitals")).scalar_one() == before
    old.engine.dispose()
