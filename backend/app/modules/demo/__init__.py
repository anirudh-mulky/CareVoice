"""Demo module: seeds synthetic data on first start; POST /api/v1/demo/reset and
/api/v1/demo/advance-day ("Simulate next day")."""

import logging

from fastapi import FastAPI

from app.core.config import Settings
from app.core.db import Database
from app.core.events import EventBus
from app.core.modules import on_startup
from app.modules.demo import service
from app.modules.demo.router import router

logger = logging.getLogger("carevoice.demo")


def _give_passwords(db: Database, bus: EventBus, password: str | None) -> None:
    n = service.give_demo_staff_passwords(db, bus, password)
    if n:
        logger.warning("Demo staff can sign in now: %s accounts got DEMO_STAFF_PASSWORD.", n)


def register(app: FastAPI, bus: EventBus) -> None:
    settings: Settings = app.state.settings
    password = service.demo_password(settings)
    if settings.demo_staff_password.get_secret_value() and password is None:
        logger.error(
            "DEMO_STAFF_PASSWORD ignored: it needs at least %s characters.",
            service.DEMO_PASSWORD_MIN,
        )
    if settings.seed_on_startup:
        on_startup(app, lambda db, bus: service.seed_if_empty(db, bus, password))
    # Also for a database filled earlier without a password (a deploy that set it later).
    on_startup(app, lambda db, bus: _give_passwords(db, bus, password))
    if settings.demo_endpoints:
        app.include_router(router)
