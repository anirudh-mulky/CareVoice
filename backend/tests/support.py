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
    }
    values.update(overrides)
    return Settings(_env_file=None, **values)


# What the doctor records at approval: the patient agreed out loud.
CONSENT = {"consent_by": "patient", "consent_method": "spoken"}
