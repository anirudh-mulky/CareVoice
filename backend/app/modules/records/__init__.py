"""Records module: the patient's profile. Who their doctors are, every hospital stay, and
everything a doctor has posted to them (notes, lab reports, replies), in one place."""

from fastapi import FastAPI

from app.core.events import CASE_RECORD_HANDED_OFF, EventBus
from app.core.storage import document_store
from app.modules.records import service
from app.modules.records.router import patient_router, staff_router


def register(app: FastAPI, bus: EventBus) -> None:
    store = document_store(app.state.settings)
    app.state.records_store = store
    app.include_router(patient_router)
    app.include_router(staff_router)
    bus.subscribe(
        CASE_RECORD_HANDED_OFF,
        lambda event, session: service.keep_case_pages(bus, store, event, session),
    )
