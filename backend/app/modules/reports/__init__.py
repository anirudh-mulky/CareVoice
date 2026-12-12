"""Reports module: the patient's spoken symptom -> read-back -> yes/no -> English report on
the doctor's dashboard. Publishes report.confirmed (and report.rejected, report.seen)."""

from fastapi import FastAPI

from app.core.events import EventBus
from app.core.modules import in_background
from app.modules.reports import retention
from app.modules.reports.router import patient_router, staff_router


def register(app: FastAPI, bus: EventBus) -> None:
    settings = app.state.settings
    if settings.retention_tick_seconds > 0:
        in_background(app, lambda: retention.purge_forever(app.state.db, bus, settings))
    app.include_router(patient_router)
    app.include_router(staff_router)
