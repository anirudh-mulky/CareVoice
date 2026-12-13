"""Patient login: a patient or carer types their phone number and a one-time code, and lands
on their own care link. Nobody can browse other patients."""

from fastapi import FastAPI

from app.core.events import EventBus
from app.modules.patient_login.router import router


def register(app: FastAPI, bus: EventBus) -> None:
    app.include_router(router)
