"""CareVoice API and static React app, served together on one port."""

import asyncio
import contextlib
import logging
import mimetypes
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import APIRouter, FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, HTMLResponse
from fastapi.staticfiles import StaticFiles
from starlette.responses import Response
from starlette.types import Scope

from app.ai.registry import install_demo_rules
from app.channels.registry import ChannelRegistry
from app.core import hospital
from app.core.auth import build_auth_router
from app.core.config import Settings, get_settings
from app.core.db import Database
from app.core.errors import register_error_handlers
from app.core.events import EventBus
from app.core.modules import load_modules
from app.core.system import build_system_router
from app.create_doctor import ensure_admin
from app.providers.registry import ProviderRegistry

logger = logging.getLogger("carevoice")

FALLBACK_PAGE = """<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>CareVoice</title></head>
<body style="font-family: system-ui; padding: 2rem">
<h1>CareVoice</h1>
<p>The API is running, but the frontend has not been built yet.</p>
<p>Run <code>cd frontend &amp;&amp; npm run build</code>,
or use <code>docker compose up --build</code>.</p>
</body></html>"""


def build_api_router(settings: Settings) -> APIRouter:
    router = APIRouter(prefix="/api/v1")

    @router.get("/health", tags=["ops"])
    def health() -> dict[str, str]:
        return {"status": "ok", "mode": settings.provider_mode, "version": settings.version}

    return router


# Slim images may not know .webp; the React build ships its photographs as WebP.
mimetypes.add_type("image/webp", ".webp")

# index.html must always be checked again, or a phone keeps an old app after an update.
# Built assets have a content hash in their name, so they never change and can be kept.
NO_CACHE = {"Cache-Control": "no-cache"}
IMMUTABLE = "public, max-age=31536000, immutable"


class HashedAssets(StaticFiles):
    async def get_response(self, path: str, scope: Scope) -> Response:
        response = await super().get_response(path, scope)
        if response.status_code == 200:
            response.headers["Cache-Control"] = IMMUTABLE
        return response


def mount_frontend(app: FastAPI, static_dir: Path) -> None:
    """Serve the React build; any non-API path returns index.html (client-side routing)."""
    index = static_dir / "index.html"
    assets = static_dir / "assets"
    if assets.is_dir():
        app.mount("/assets", HashedAssets(directory=assets), name="assets")

    @app.api_route(
        "/api/{rest:path}",
        methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
        include_in_schema=False,
    )
    def api_not_found(rest: str) -> None:
        raise HTTPException(status_code=404, detail="Not found")

    @app.get("/{full_path:path}", include_in_schema=False, response_model=None)
    def spa(full_path: str) -> FileResponse | HTMLResponse:
        candidate = (static_dir / full_path).resolve()
        if full_path and candidate.is_file() and candidate.is_relative_to(static_dir.resolve()):
            return FileResponse(candidate, headers=NO_CACHE)  # e.g. favicon.svg: not hashed
        if index.is_file():
            return FileResponse(index, headers=NO_CACHE)
        return HTMLResponse(FALLBACK_PAGE, headers=NO_CACHE)


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or get_settings()
    db = Database(settings.database_url)
    bus = EventBus()

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        # Upgrade in place, never by dropping tables: create new tables, add new nullable
        # columns, and refuse to start on any other change rather than lose patient data.
        db.create_all()
        added = db.add_missing_columns()
        if added:
            logger.warning("Database upgraded in place: added %s", ", ".join(added))
        drift = db.schema_drift()
        if drift:
            raise RuntimeError(
                f"Database schema is out of date ({', '.join(drift)}). Back up the data, then "
                "migrate it by hand, or for demo data only run `make reset`."
            )
        for hook in app.state.startup_hooks:
            hook(db, bus)
        # A real deploy's way in (ADMIN_EMAIL, ADMIN_PASSWORD): after the hooks, so the admin
        # joins the hospital that is already there.
        ensure_admin(db, bus, settings)
        tasks = [asyncio.create_task(loop()) for loop in app.state.background_loops]
        logger.warning(
            "CareVoice ready on :%s (%s mode, modules: %s)",
            settings.port,
            settings.provider_mode,
            ", ".join(app.state.modules) or "none",
        )
        yield
        for task in tasks:
            task.cancel()
        for task in tasks:
            with contextlib.suppress(asyncio.CancelledError):
                await task
        db.engine.dispose()

    app = FastAPI(
        title="CareVoice API",
        version=settings.version,
        docs_url="/api/docs",
        openapi_url="/api/openapi.json",
        lifespan=lifespan,
    )
    app.state.settings = settings
    hospital.configure(settings.hospital_phone)
    app.state.db = db
    app.state.bus = bus
    app.state.providers = ProviderRegistry(settings)
    install_demo_rules(app.state.providers)
    app.state.channels = ChannelRegistry(settings)
    app.state.startup_hooks = []
    app.state.background_loops = []

    register_error_handlers(app)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=[settings.frontend_origin],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    app.include_router(build_api_router(settings))
    app.include_router(build_system_router())
    app.include_router(build_auth_router())
    load_modules(app, bus, settings.module_names)
    # Last: the SPA catch-all must not shadow module routes.
    mount_frontend(app, settings.static_dir)
    return app


app = create_app()
