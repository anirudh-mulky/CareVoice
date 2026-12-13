"""Capture module: case sheet photos from the doctor's phone, read into a case record.

The phone adds pages to an upload; the laptop polls the same upload, so no file ever passes
through WhatsApp, the gallery or a cable. Pages are read one at a time in the background; the
case record is fixed by typing or voice, then handed to the discharge card.
"""

from fastapi import FastAPI

from app.core.events import DISCHARGE_APPROVED, DRAFT_DISCARDED, EventBus
from app.core.modules import in_background, on_startup
from app.core.storage import document_store
from app.modules.capture import retention, service
from app.modules.capture.router import router


def register(app: FastAPI, bus: EventBus) -> None:
    app.state.document_store = document_store(app.state.settings)
    app.include_router(router)
    on_startup(app, service.fail_interrupted)
    bus.subscribe(
        DISCHARGE_APPROVED, lambda event, session: service.on_approved(bus, event, session)
    )
    bus.subscribe(
        DRAFT_DISCARDED, lambda event, session: service.on_draft_discarded(event, session)
    )
    settings = app.state.settings
    if settings.retention_tick_seconds > 0:
        store = app.state.document_store
        in_background(app, lambda: retention.purge_forever(app.state.db, bus, store, settings))
