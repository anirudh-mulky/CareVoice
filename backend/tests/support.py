from pathlib import Path
from typing import Any

from app.core.config import Settings


def make_settings(tmp_path: Path, **overrides: Any) -> Settings:
    values: dict[str, Any] = {
        "database_url": f"sqlite:///{tmp_path / 'test.db'}",
        "static_dir": tmp_path / "static",
        "media_dir": tmp_path / "media",
        "reminder_tick_seconds": 0,  # tests fire reminders explicitly
        "escalation_tick_seconds": 0,  # tests escalate explicitly
        "retention_tick_seconds": 0,  # tests purge explicitly
        # Tests run like local dev: demo sign-in and sign-up on. real_deploy_settings() is
        # the default deploy, with both off.
        "demo_endpoints": True,
        "allow_staff_signup": True,
        "hospital_phone": "+91 90000 00000",  # a placeholder, as on the demo deploy
    }
    values.update(overrides)
    return Settings(_env_file=None, **values)


def real_deploy_settings(tmp_path: Path) -> Settings:
    """Settings as a deploy gets them with no flags set: only the test paths overridden."""
    values: dict[str, Any] = {
        "database_url": f"sqlite:///{tmp_path / 'test.db'}",
        "static_dir": tmp_path / "static",
        "media_dir": tmp_path / "media",
        "reminder_tick_seconds": 0,
        "escalation_tick_seconds": 0,
        "retention_tick_seconds": 0,
    }
    return Settings(_env_file=None, **values)


# What the doctor records at approval: the patient agreed out loud.
CONSENT = {"consent_by": "patient", "consent_method": "spoken"}


def sign_in_as(client: Any, person: str) -> None:
    """Sign the test client in as a seeded person ("dr-fathima", "nurse-anita") via "Try as"."""
    res = client.post(f"/api/v1/auth/demo?person={person}")
    assert res.status_code == 200, res.text
