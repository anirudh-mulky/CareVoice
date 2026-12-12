"""Org module: the hospital's structure (branches, departments, wards) and its staff.

Admins and medical superintendents invite staff, check registrations and switch accounts off;
everyone signed in can read the structure (the discharge form's ward and consultant pickers)."""

from fastapi import FastAPI

from app.core.events import EventBus
from app.modules.org.router import router


def register(app: FastAPI, bus: EventBus) -> None:
    app.include_router(router)
