import uuid
from typing import Any

from fastapi import APIRouter, BackgroundTasks, Depends, Request, Response
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.context import current_doctor, require_staff
from app.core.db import get_session
from app.core.errors import AppError
from app.core.permissions import require
from app.core.ratelimit import limit
from app.core.storage import DocumentStore
from app.modules.capture import service
from app.modules.capture.layout import layout
from app.modules.capture.schemas import (
    ApplyIn,
    CaseRecordOut,
    PageAdded,
    PageOrder,
    RecordSection,
    UploadOut,
    VoiceEditIn,
    VoiceEditOut,
)

router = APIRouter(prefix="/api/v1", tags=["capture"], dependencies=[Depends(require_staff)])

PAGE_BODY = {
    "requestBody": {
        "required": True,
        "content": {
            kind: {"schema": {"type": "string", "format": "binary"}}
            for kind in ("image/jpeg", "image/png", "image/webp", "application/pdf")
        },
    }
}


def _settings(request: Request) -> Settings:
    settings: Settings = request.app.state.settings
    return settings


def _store(request: Request) -> DocumentStore:
    store: DocumentStore = request.app.state.document_store
    return store


def _out(request: Request, session: Session, upload: object) -> UploadOut:
    return service.upload_out(session, upload, _settings(request))  # type: ignore[arg-type]


@router.post("/uploads", response_model=UploadOut, status_code=201)
def create_upload(request: Request, session: Session = Depends(get_session)) -> UploadOut:
    """Start a set of case sheet photos. The phone opens capture_url to add pages."""
    staff = require(current_doctor(session), "prepare_discharge")
    upload = service.create_upload(session, request.app.state.bus, staff)
    return _out(request, session, upload)


@router.get("/uploads/{upload_id}", response_model=UploadOut)
def get_upload(
    upload_id: uuid.UUID, request: Request, session: Session = Depends(get_session)
) -> UploadOut:
    """Polled by the phone and the laptop while pages arrive and are read."""
    upload = service.get_upload(session, current_doctor(session), upload_id)
    return _out(request, session, upload)


@router.post(
    "/uploads/{upload_id}/pages",
    response_model=PageAdded,
    status_code=201,
    openapi_extra=PAGE_BODY,
)
async def add_page(
    upload_id: uuid.UUID, request: Request, session: Session = Depends(get_session)
) -> PageAdded:
    """One page: a photo (JPEG, PNG, WebP) or a PDF as the raw request body."""
    limit(request, "capture", 60, 60)
    settings = _settings(request)
    declared = int(request.headers.get("content-length") or 0)
    if declared > settings.upload_max_page_bytes:
        mb = settings.upload_max_page_bytes // 1_000_000
        raise AppError(413, "page_too_large", f"That page is too large ({mb} MB at most).")
    staff = require(current_doctor(session), "prepare_discharge")
    data = await request.body()
    n = service.add_page(
        session,
        request.app.state.bus,
        _store(request),
        settings,
        staff,
        upload_id,
        data,
        request.headers.get("content-type", ""),
    )
    return PageAdded(n=n)


@router.put("/uploads/{upload_id}/pages/order", response_model=UploadOut)
def reorder_pages(
    upload_id: uuid.UUID, body: PageOrder, request: Request, session: Session = Depends(get_session)
) -> UploadOut:
    staff = require(current_doctor(session), "prepare_discharge")
    upload = service.reorder(session, request.app.state.bus, staff, upload_id, body.order)
    return _out(request, session, upload)


@router.delete("/uploads/{upload_id}/pages/{n}", response_model=UploadOut)
def delete_page(
    upload_id: uuid.UUID, n: int, request: Request, session: Session = Depends(get_session)
) -> UploadOut:
    """Delete one page (a retake is delete, then add)."""
    staff = require(current_doctor(session), "prepare_discharge")
    upload = service.delete_page(
        session, request.app.state.bus, _store(request), staff, upload_id, n
    )
    return _out(request, session, upload)


@router.delete("/uploads/{upload_id}/pages", response_model=UploadOut)
def delete_photos(
    upload_id: uuid.UUID, request: Request, session: Session = Depends(get_session)
) -> UploadOut:
    """Delete photos now: every page file goes; what was read from them and the record stay."""
    staff = require(current_doctor(session), "prepare_discharge")
    upload = service.delete_photos_now(
        session, request.app.state.bus, _store(request), staff, upload_id
    )
    return _out(request, session, upload)


@router.get(
    "/uploads/{upload_id}/pages/{n}",
    response_class=Response,
    responses={200: {"content": {"image/jpeg": {}, "application/pdf": {}}}},
)
def page_image(
    upload_id: uuid.UUID, n: int, request: Request, session: Session = Depends(get_session)
) -> Response:
    """The page's photo, for staff of the same hospital only. Never a public URL, never cached."""
    data, content_type = service.page_bytes(
        session, _store(request), current_doctor(session), upload_id, n
    )
    return Response(
        content=data,
        media_type=content_type,
        headers={"Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff"},
    )


@router.post("/uploads/{upload_id}/read", response_model=UploadOut, status_code=202)
def read_pages(
    upload_id: uuid.UUID,
    request: Request,
    background: BackgroundTasks,
    session: Session = Depends(get_session),
) -> UploadOut:
    """Read every page in the background, then build the case record. Poll the upload."""
    staff = require(current_doctor(session), "prepare_discharge")
    started = service.start_reading(session, request.app.state.bus, staff, upload_id)
    upload = service.get_upload(session, staff, upload_id)
    out = _out(request, session, upload)
    if started:
        session.commit()  # the background work opens its own session and must see "reading"
        background.add_task(
            service.read_upload,
            request.app.state.db,
            request.app.state.bus,
            request.app.state.providers,
            _store(request),
            upload_id,
        )
    return out


@router.delete("/uploads/{upload_id}", status_code=204)
def discard_upload(
    upload_id: uuid.UUID, request: Request, session: Session = Depends(get_session)
) -> Response:
    """Cancel: the pages, their files and any draft record are deleted at once."""
    staff = require(current_doctor(session), "prepare_discharge")
    service.discard(session, request.app.state.bus, _store(request), staff, upload_id)
    return Response(status_code=204)


@router.get("/case-records/layout", response_model=list[RecordSection])
def record_layout() -> list[RecordSection]:
    """Sections and fields of the record screen, Patient fields first (from the schema)."""
    return [RecordSection.model_validate(s) for s in layout()]


@router.get("/case-records/{record_id}", response_model=CaseRecordOut)
def get_record(record_id: uuid.UUID, session: Session = Depends(get_session)) -> CaseRecordOut:
    """The case record with its unclear fields, where each field came from, and hints."""
    row = service.load_record(session, current_doctor(session), record_id)
    return service.record_out(session, row)


@router.patch("/case-records/{record_id}", response_model=CaseRecordOut)
def edit_record(
    record_id: uuid.UUID,
    body: dict[str, Any],
    request: Request,
    session: Session = Depends(get_session),
) -> CaseRecordOut:
    """Typed edits: a partial record ({"allergies": ["Sulfa"], "follow_up": {"date": ...}})."""
    staff = require(current_doctor(session), "prepare_discharge")
    row = service.load_record(session, staff, record_id)
    row = service.patch_record(session, request.app.state.bus, staff, row, body)
    return service.record_out(session, row)


@router.post("/case-records/{record_id}/voice-edit", response_model=VoiceEditOut)
async def voice_edit(
    record_id: uuid.UUID,
    body: VoiceEditIn,
    request: Request,
    session: Session = Depends(get_session),
) -> VoiceEditOut:
    """A spoken change -> proposed before/after lines. Nothing changes until Apply."""
    limit(request, "voice_edit", 30, 60)
    staff = require(current_doctor(session), "prepare_discharge")
    row = service.load_record(session, staff, record_id)
    return await service.voice_edit(session, request.app.state.providers, row, body.transcript)


@router.post("/case-records/{record_id}/apply", response_model=CaseRecordOut)
def apply_changes(
    record_id: uuid.UUID, body: ApplyIn, request: Request, session: Session = Depends(get_session)
) -> CaseRecordOut:
    """Save the proposed changes the doctor accepted; they are marked as dictated."""
    staff = require(current_doctor(session), "prepare_discharge")
    row = service.load_record(session, staff, record_id)
    changes: list[tuple[str, str, Any]] = [(c.op, c.path, c.value) for c in body.changes]
    row = service.apply_changes(session, request.app.state.bus, staff, row, changes, "dictation")
    return service.record_out(session, row)
