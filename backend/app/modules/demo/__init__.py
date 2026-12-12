"""Demo module: seeds synthetic data on first start; POST /api/v1/demo/reset and
/api/v1/demo/advance-day ("Simulate next day")."""

from fastapi import FastAPI

from app.core.config import Settings
from app.core.events import EventBus
from app.core.modules import on_startup
from app.modules.demo import service
from app.modules.demo.router import router


def register(app: FastAPI, bus: EventBus) -> None:
    settings: Settings = app.state.settings
    if settings.seed_on_startup:
        password = service.demo_password(settings)
        on_startup(app, lambda db, bus: service.seed_if_empty(db, bus, password))
    if settings.demo_endpoints:
        app.include_router(router)
