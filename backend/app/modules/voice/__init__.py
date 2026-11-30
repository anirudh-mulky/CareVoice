"""Voice module: server-side speech for real mode. POST /api/v1/voice/transcribe turns a
recording into text; POST /api/v1/patient/{token}/speak (and /api/v1/voice/speak for staff)
returns cached MP3 audio. Messages to patients get their audio made in the background as soon
as they are sent, and the fixed safety and teach-back lines are made once at startup."""

import uuid

from fastapi import FastAPI
from sqlalchemy.orm import Session

from app.core.events import MESSAGE_SENT, DomainEvent, EventBus
from app.core.models import Message, MessageDirection
from app.core.modules import in_background
from app.modules.voice import service
from app.modules.voice.router import patient_router, router


def register(app: FastAPI, bus: EventBus) -> None:
    app.include_router(router)
    app.include_router(patient_router)

    def on_message_sent(event: DomainEvent, session: Session) -> None:
        message_id = event.payload.get("message_id")
        if not message_id:
            return
        message = session.get(Message, uuid.UUID(str(message_id)))
        if message is None or message.direction is not MessageDirection.to_patient:
            return
        service.pregenerate(
            app.state.providers,
            app.state.settings,
            message.text_native or message.text_en or "",
            message.language,
        )

    bus.subscribe(MESSAGE_SENT, on_message_sent)

    async def warm() -> None:
        await service.warm_fixed_phrases(app.state.providers, app.state.settings)

    in_background(app, warm)
