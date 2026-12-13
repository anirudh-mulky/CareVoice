"""Phone capture of case sheets: uploads, pages, background reading and the case record.

The phone adds each page the moment it is taken; the laptop polls the same upload. Every
query is scoped to the signed-in person's hospital: an upload of another hospital answers 404,
the same as one that does not exist.
"""

import logging
import uuid
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.ai.document import IMAGE_TYPES, PDF, media_type, summary_text
from app.ai.registry import run_task
from app.ai.tasks.common import TemplateRef
from app.ai.tasks.edit_case_record.schema import EditCaseRecordInput, EditCaseRecordOutput
from app.ai.tasks.extract_case_record import record as rec_tools
from app.ai.tasks.extract_case_record.schema import (
    CaseRecord,
    ExtractCaseRecordInput,
    PageText,
    joined_text,
)
from app.core.config import Settings
from app.core.context import Staff
from app.core.db import Database
from app.core.errors import AppError
from app.core.events import (
    CASE_PAGE_ADDED,
    CASE_PAGE_DELETED,
    CASE_PAGES_REORDERED,
    CASE_PHOTOS_DELETED,
    CASE_READ_FINISHED,
    CASE_READ_STARTED,
    CASE_RECORD_APPROVED,
    CASE_RECORD_EDITED,
    CASE_UPLOAD_CREATED,
    CASE_UPLOAD_DISCARDED,
    DomainEvent,
    EventBus,
)
from app.core.models import (
    ActorType,
    CasePage,
    CaseRecordRow,
    CaseRecordStatus,
    CaseUpload,
    Discharge,
    Hospital,
    PageStatus,
    Role,
    Template,
    UploadStatus,
    User,
)
from app.core.storage import DocumentStore
from app.modules.capture.schemas import (
    CaseRecordOut,
    PageOut,
    ProposedChange,
    UploadOut,
    VoiceEditOut,
)
from app.providers.registry import ProviderRegistry

logger = logging.getLogger("carevoice.capture")

ACCEPTED = IMAGE_TYPES | {PDF}
EXTENSION = {"image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", PDF: "pdf"}
EDITABLE = (UploadStatus.collecting, UploadStatus.ready, UploadStatus.failed)
FINISHED = (UploadStatus.approved, UploadStatus.discarded)


def _actor(staff: Staff) -> ActorType:
    return ActorType.nurse if staff.role is Role.nurse else ActorType.doctor


def _event(
    session: Session, bus: EventBus, staff: Staff | None, event_type: str, **payload: Any
) -> None:
    bus.publish(
        session,
        DomainEvent(
            type=event_type,
            hospital_id=payload.pop("hospital_id", staff.hospital_id if staff else None),
            discharge_id=payload.pop("discharge_id", None),
            actor_type=_actor(staff) if staff else ActorType.system,
            actor_id=staff.id if staff else None,
            payload={k: str(v) if isinstance(v, uuid.UUID) else v for k, v in payload.items()},
        ),
    )


# ---- uploads -------------------------------------------------------------------------------


def _load(session: Session, staff: Staff, upload_id: uuid.UUID) -> CaseUpload:
    upload = session.get(CaseUpload, upload_id)
    if upload is None or upload.hospital_id != staff.hospital_id:
        raise AppError(404, "not_found", "That upload was not found.")
    return upload


def _pages(session: Session, upload_id: uuid.UUID) -> list[CasePage]:
    query = select(CasePage).where(CasePage.upload_id == upload_id).order_by(CasePage.n)
    return list(session.scalars(query))


def page_out(page: CasePage) -> PageOut:
    return PageOut(
        id=page.id,
        n=page.n,
        kind=page.kind,
        content_type=page.content_type,
        status=page.status,
        size=page.size_bytes,
        error=page.error,
        has_file=page.storage_key is not None,
    )


def upload_out(session: Session, upload: CaseUpload, settings: Settings) -> UploadOut:
    creator = session.get(User, upload.created_by)
    return UploadOut(
        id=upload.id,
        status=upload.status,
        pages=[page_out(p) for p in _pages(session, upload.id)],
        record_id=upload.record_id,
        error=upload.error,
        created_by=creator.name if creator else "",
        created_at=upload.created_at,
        capture_url=f"/doctor/capture/{upload.id}",
        max_pages=settings.upload_max_pages,
    )


def create_upload(session: Session, bus: EventBus, staff: Staff) -> CaseUpload:
    upload = CaseUpload(hospital_id=staff.hospital_id, created_by=staff.id)
    session.add(upload)
    session.flush()
    _event(session, bus, staff, CASE_UPLOAD_CREATED, upload_id=upload.id)
    return upload


def get_upload(session: Session, staff: Staff, upload_id: uuid.UUID) -> CaseUpload:
    return _load(session, staff, upload_id)


def _editable(upload: CaseUpload) -> None:
    if upload.status is UploadStatus.reading:
        raise AppError(409, "upload_reading", "The pages are being read. Wait a moment.")
    if upload.status not in EDITABLE:
        raise AppError(409, "upload_closed", "This upload is finished and cannot be changed.")


def _renumber(pages: list[CasePage]) -> None:
    for i, page in enumerate(pages, start=1):
        page.n = i


def add_page(
    session: Session,
    bus: EventBus,
    store: DocumentStore,
    settings: Settings,
    staff: Staff,
    upload_id: uuid.UUID,
    data: bytes,
    content_type: str,
) -> int:
    upload = _load(session, staff, upload_id)
    _editable(upload)
    kind = media_type(content_type)
    if kind not in ACCEPTED:
        raise AppError(415, "unsupported_page", "Add a photo (JPEG, PNG or WebP) or a PDF.")
    if not data:
        raise AppError(422, "empty_page", "That page is empty. Take it again.")
    if len(data) > settings.upload_max_page_bytes:
        mb = settings.upload_max_page_bytes // 1_000_000
        raise AppError(413, "page_too_large", f"That page is too large ({mb} MB at most).")
    pages = _pages(session, upload.id)
    if len(pages) >= settings.upload_max_pages:
        raise AppError(
            422, "too_many_pages", f"An upload holds {settings.upload_max_pages} pages at most."
        )
    page = CasePage(
        id=uuid.uuid4(),
        hospital_id=upload.hospital_id,
        upload_id=upload.id,
        n=len(pages) + 1,
        kind="pdf" if kind == PDF else "image",
        content_type=kind,
        size_bytes=len(data),
    )
    # No names in the path: hospital / upload / page id. A retaken page gets a new id.
    page.storage_key = f"{upload.hospital_id.hex}/{upload.id.hex}/{page.id.hex}.{EXTENSION[kind]}"
    store.put(page.storage_key, data, kind)
    session.add(page)
    upload.status = UploadStatus.collecting
    upload.error = None
    session.flush()
    _event(session, bus, staff, CASE_PAGE_ADDED, upload_id=upload.id, n=page.n, page_kind=page.kind)
    return page.n


def reorder(
    session: Session, bus: EventBus, staff: Staff, upload_id: uuid.UUID, order: list[int]
) -> CaseUpload:
    upload = _load(session, staff, upload_id)
    _editable(upload)
    pages = {p.n: p for p in _pages(session, upload.id)}
    if sorted(order) != sorted(pages):
        raise AppError(422, "bad_order", "Send every page number once, in the new order.")
    ordered = [pages[n] for n in order]
    for page in ordered:  # avoid two pages holding the same number mid-way
        page.n += 1000
    session.flush()
    _renumber(ordered)
    upload.status = UploadStatus.collecting
    session.flush()
    _event(session, bus, staff, CASE_PAGES_REORDERED, upload_id=upload.id, order=order)
    return upload


def delete_page(
    session: Session,
    bus: EventBus,
    store: DocumentStore,
    staff: Staff,
    upload_id: uuid.UUID,
    n: int,
) -> CaseUpload:
    upload = _load(session, staff, upload_id)
    _editable(upload)
    pages = _pages(session, upload.id)
    page = next((p for p in pages if p.n == n), None)
    if page is None:
        raise AppError(404, "not_found", "That page was not found.")
    if page.storage_key:
        store.delete(page.storage_key)
    session.delete(page)
    session.flush()
    _renumber([p for p in pages if p is not page])
    upload.status = UploadStatus.collecting
    session.flush()
    _event(session, bus, staff, CASE_PAGE_DELETED, upload_id=upload.id, n=n)
    return upload


def page_bytes(
    session: Session, store: DocumentStore, staff: Staff, upload_id: uuid.UUID, n: int
) -> tuple[bytes, str]:
    upload = _load(session, staff, upload_id)
    page = session.scalar(select(CasePage).where(CasePage.upload_id == upload.id, CasePage.n == n))
    if page is None or page.storage_key is None:
        raise AppError(404, "not_found", "That page photo is not here (deleted or never taken).")
    try:
        return store.get(page.storage_key), page.content_type
    except FileNotFoundError as exc:
        raise AppError(404, "not_found", "That page photo is not here any more.") from exc


def delete_photos(
    session: Session,
    bus: EventBus,
    store: DocumentStore,
    upload: CaseUpload,
    staff: Staff | None,
    reason: str,
    retention_days: int | None = None,
) -> int:
    """Delete every page file of an upload; the pages' text and the record stay."""
    count = store.delete_prefix(f"{upload.hospital_id.hex}/{upload.id.hex}")
    had = 0
    for page in _pages(session, upload.id):
        if page.storage_key:
            had += 1
            page.storage_key = None
    record = session.get(CaseRecordRow, upload.record_id) if upload.record_id else None
    if record is not None and record.photos_deleted_at is None:
        record.photos_deleted_at = datetime.now(UTC)
    if had or count:
        _event(
            session,
            bus,
            staff,
            CASE_PHOTOS_DELETED,
            hospital_id=upload.hospital_id,
            discharge_id=record.discharge_id if record is not None else None,
            upload_id=upload.id,
            pages=had,
            reason=reason,
            retention_days=retention_days,
        )
    return had


def delete_photos_now(
    session: Session, bus: EventBus, store: DocumentStore, staff: Staff, upload_id: uuid.UUID
) -> CaseUpload:
    upload = _load(session, staff, upload_id)
    if upload.status is UploadStatus.reading:
        raise AppError(409, "upload_reading", "The pages are being read. Wait a moment.")
    delete_photos(session, bus, store, upload, staff, "staff")
    session.flush()
    return upload


def discard(
    session: Session, bus: EventBus, store: DocumentStore, staff: Staff, upload_id: uuid.UUID
) -> None:
    upload = _load(session, staff, upload_id)
    if upload.status is UploadStatus.approved:
        raise AppError(409, "upload_closed", "This record was approved; it stays for the file.")
    if upload.status is UploadStatus.discarded:
        return
    store.delete_prefix(f"{upload.hospital_id.hex}/{upload.id.hex}")
    for page in _pages(session, upload.id):
        session.delete(page)
    if upload.record_id and (record := session.get(CaseRecordRow, upload.record_id)):
        session.delete(record)
    upload.record_id = None
    upload.status = UploadStatus.discarded
    upload.error = None
    session.flush()
    _event(session, bus, staff, CASE_UPLOAD_DISCARDED, upload_id=upload.id)


# ---- reading -------------------------------------------------------------------------------


def start_reading(session: Session, bus: EventBus, staff: Staff, upload_id: uuid.UUID) -> bool:
    """Mark the upload reading. False if it already is (a double tap starts nothing)."""
    upload = _load(session, staff, upload_id)
    if upload.status is UploadStatus.reading:
        return False
    _editable(upload)
    pages = _pages(session, upload.id)
    if not pages:
        raise AppError(422, "no_pages", "Add at least one page first.")
    if all(p.storage_key is None and not p.text for p in pages):
        raise AppError(422, "no_pages", "These pages' photos were deleted. Take them again.")
    upload.status = UploadStatus.reading
    upload.error = None
    session.flush()
    _event(session, bus, staff, CASE_READ_STARTED, upload_id=upload.id, pages=len(pages))
    return True


def templates_of(session: Session, hospital_id: uuid.UUID) -> list[TemplateRef]:
    latest = (
        select(Template.id, func.max(Template.version).label("version"))
        .where(Template.hospital_id == hospital_id)
        .group_by(Template.id)
        .subquery()
    )
    rows = session.scalars(
        select(Template).join(
            latest, (Template.id == latest.c.id) & (Template.version == latest.c.version)
        )
    )
    return [TemplateRef(name=t.name, condition=t.condition) for t in rows]


async def read_upload(
    db: Database,
    bus: EventBus,
    providers: ProviderRegistry,
    store: DocumentStore,
    upload_id: uuid.UUID,
) -> None:
    """Background work: read each page on its own, then build the case record."""
    try:
        await _read(db, bus, providers, store, upload_id)
    except Exception:  # never leave an upload stuck in "reading"
        logger.exception("reading upload %s failed", upload_id)
        with db.session() as session:
            upload = session.get(CaseUpload, upload_id)
            if upload is not None and upload.status is UploadStatus.reading:
                upload.status = UploadStatus.failed
                upload.error = "Something went wrong while reading. Tap Read the pages again."
                _event(
                    session,
                    bus,
                    None,
                    CASE_READ_FINISHED,
                    hospital_id=upload.hospital_id,
                    upload_id=upload.id,
                    status="failed",
                )


async def _read(
    db: Database,
    bus: EventBus,
    providers: ProviderRegistry,
    store: DocumentStore,
    upload_id: uuid.UUID,
) -> None:
    with db.session() as session:
        upload = session.get(CaseUpload, upload_id)
        if upload is None or upload.status is not UploadStatus.reading:
            return
        pages = [
            (p.id, p.n, p.storage_key, p.content_type, p.text) for p in _pages(session, upload_id)
        ]

    # One page per call: a model that fails on one page costs only that page.
    for page_id, n, key, content_type, kept_text in pages:
        text: str | None = None
        error: str | None = None
        if key is None:
            text = kept_text  # photo deleted, or a demo page that is only text
            error = None if text else "This page's photo was deleted. Take it again."
        else:
            try:
                data = store.get(key)
                text = (await summary_text(providers, data, content_type)).text
            except AppError as exc:
                error = exc.message
            except FileNotFoundError:
                error = "This page's photo is missing. Take it again."
        with db.session() as session:
            page = session.get(CasePage, page_id)
            if page is None:
                continue
            page.text = text
            page.status = PageStatus.read if text else PageStatus.failed
            page.error = None if text else (error or f"Page {n} could not be read.")

    with db.session() as session:
        upload = session.get(CaseUpload, upload_id)
        if upload is None or upload.status is not UploadStatus.reading:
            return  # discarded while reading
        read = [p for p in _pages(session, upload_id) if p.status is PageStatus.read and p.text]
        if not read:
            first = next((p.error for p in _pages(session, upload_id) if p.error), None)
            upload.status = UploadStatus.failed
            upload.error = f"No page could be read. {first or ''}".strip()
            _event(
                session,
                bus,
                None,
                CASE_READ_FINISHED,
                hospital_id=upload.hospital_id,
                upload_id=upload.id,
                status="failed",
            )
            return
        hospital_id = upload.hospital_id
        page_texts = [PageText(n=p.n, text=p.text or "") for p in read]
        templates = templates_of(session, hospital_id)

    result = await run_task(
        providers,
        "extract_case_record",
        ExtractCaseRecordInput(pages=page_texts, templates=templates),
    )
    extracted: CaseRecord = result.output

    with db.session() as session:
        upload = session.get(CaseUpload, upload_id)
        if upload is None or upload.status is not UploadStatus.reading:
            return
        hospital = session.get(Hospital, hospital_id)
        if hospital is not None:
            extracted.hospital_name = hospital.name  # from the hospital, never from the page
        valid_pages = {p.n for p in page_texts}
        provenance: dict[str, Any] = {}
        for path, n in extracted.provenance.items():
            try:
                rec_tools.kind_of(path)
            except rec_tools.PathError:
                continue
            if n in valid_pages:
                provenance[path] = n
        flagged: list[str] = []
        for path in extracted.unclear_fields:
            try:
                rec_tools.kind_of(path)
            except rec_tools.PathError:
                continue
            flagged.append(path)
        text = joined_text(page_texts)
        for i, what in rec_tools.unbacked(extracted, text):
            for part in ("name", "dose", "frequency"):
                if part in what:
                    flagged.append(f"discharge_medicines[{i}].{part}")
        fields = extracted.model_dump(mode="json", exclude={"unclear_fields", "provenance"})
        record = session.get(CaseRecordRow, upload.record_id) if upload.record_id else None
        if record is None:
            record = CaseRecordRow(hospital_id=hospital_id, upload_id=upload.id)
            session.add(record)
        record.data = fields
        record.provenance = provenance
        record.unclear_fields = _unclear(extracted, flagged)
        record.status = CaseRecordStatus.draft
        session.flush()
        upload.record_id = record.id
        upload.status = UploadStatus.ready
        failed = [p.n for p in _pages(session, upload_id) if p.status is PageStatus.failed]
        upload.error = (
            f"Page {', '.join(map(str, failed))} could not be read. Retake it and read again."
            if failed
            else None
        )
        _event(
            session,
            bus,
            None,
            CASE_READ_FINISHED,
            hospital_id=hospital_id,
            upload_id=upload.id,
            status="ready",
            pages_read=len(page_texts),
            pages_failed=len(failed),
            source=result.source.value,
        )


def _unclear(rec: CaseRecord, flagged: list[str]) -> list[str]:
    """Flagged paths plus the required ones still empty, each once, in a stable order."""
    out: list[str] = []
    for path in [*flagged, *rec_tools.missing_required(rec)]:
        if path not in out:
            out.append(path)
    return out


def fail_interrupted(db: Database, bus: EventBus) -> None:
    """At startup: an upload left "reading" by a restart is marked failed, to read again."""
    with db.session() as session:
        for upload in session.scalars(
            select(CaseUpload).where(CaseUpload.status == UploadStatus.reading)
        ):
            upload.status = UploadStatus.failed
            upload.error = "Reading was interrupted. Tap Read the pages again."


# ---- the case record -----------------------------------------------------------------------


def load_record(session: Session, staff: Staff, record_id: uuid.UUID) -> CaseRecordRow:
    row = session.get(CaseRecordRow, record_id)
    if row is None or row.hospital_id != staff.hospital_id:
        raise AppError(404, "not_found", "That case record was not found.")
    return row


def _hints(rec: CaseRecord, row: CaseRecordRow, session: Session) -> dict[str, str]:
    hints: dict[str, str] = {}
    texts = [p.text or "" for p in _pages(session, row.upload_id)]
    text = "\n".join(texts)
    for i, what in rec_tools.unbacked(rec, text):
        name = rec.discharge_medicines[i].name or f"Medicine {i + 1}"
        for part in ("name", "dose", "frequency"):
            path = f"discharge_medicines[{i}].{part}"
            if part in what and row.provenance.get(path) not in ("typed", "dictation"):
                hints[path] = f"{name}: the {part} was not found on any page. Check it."
    for path in rec_tools.missing_required(rec):
        hints.setdefault(path, "Needed before approval.")
    if rec.allergies is None:
        hints["allergies"] = (
            "No page has an allergy line. Ask the patient; say none if they have none."
        )
    if rec.discharge_type == "death":
        hints["discharge_type"] = "No care card is made for a patient who died."
    return hints


def record_out(session: Session, row: CaseRecordRow) -> CaseRecordOut:
    rec = CaseRecord.model_validate(row.data)
    return CaseRecordOut(
        id=row.id,
        upload_id=row.upload_id,
        status=row.status,
        record=rec.model_dump(mode="json", exclude={"unclear_fields", "provenance"}),
        provenance=dict(row.provenance or {}),
        unclear_fields=list(row.unclear_fields or []),
        required_missing=rec_tools.missing_required(rec),
        hints=_hints(rec, row, session),
        pages=[page_out(p) for p in _pages(session, row.upload_id)],
        discharge_id=row.discharge_id,
        approved_at=row.approved_at,
        photos_deleted_at=row.photos_deleted_at,
        updated_at=row.updated_at,
    )


def _leaves(value: Any, prefix: str) -> list[tuple[str, Any]]:
    """A partial record as (path, value) pairs: objects open up, anything else is one value."""
    if isinstance(value, dict) and prefix:
        try:
            kind = rec_tools.kind_of(prefix)
        except rec_tools.PathError:
            return [(prefix, value)]
        if isinstance(kind, type) and hasattr(kind, "model_fields"):
            out: list[tuple[str, Any]] = []
            for key, sub in value.items():
                out += _leaves(sub, f"{prefix}.{key}")
            return out
    return [(prefix, value)]


def _changed(old: Any, new: Any, path: str) -> list[str]:
    """Which paths really changed (so a list edit marks only the item that changed)."""
    if old == new:
        return []
    if isinstance(old, list) and isinstance(new, list) and len(old) == len(new):
        out: list[str] = []
        for i, (a, b) in enumerate(zip(old, new, strict=True)):
            out += _changed(a, b, f"{path}[{i}]")
        return out
    if isinstance(old, dict) and isinstance(new, dict):
        out = []
        for key in sorted(set(old) | set(new)):
            out += _changed(old.get(key), new.get(key), f"{path}.{key}")
        return out
    return [path]


def _mark(row: CaseRecordRow, paths: list[str], source: str, list_paths: list[str]) -> None:
    """Edited paths come from the person now: not unclear, and their source changes."""
    provenance = dict(row.provenance or {})
    for path in list_paths:  # a list that changed length: its items' pages no longer line up
        for key in [k for k in provenance if k != path and rec_tools.under(k, path)]:
            provenance.pop(key)
    for path in paths:
        provenance[path] = source
    row.provenance = provenance
    rec = CaseRecord.model_validate(row.data)
    kept = [
        p
        for p in (row.unclear_fields or [])
        if not any(rec_tools.under(p, e) or rec_tools.under(e, p) for e in paths)
    ]
    row.unclear_fields = _unclear(rec, kept)


def _closed(row: CaseRecordRow) -> None:
    if row.status is CaseRecordStatus.approved or row.discharge_id is not None:
        raise AppError(
            409,
            "record_closed",
            "This record already became a care card. Change the card on its discharge page.",
        )


def apply_changes(
    session: Session,
    bus: EventBus,
    staff: Staff,
    row: CaseRecordRow,
    changes: list[tuple[str, str, Any]],
    source: str,
) -> CaseRecordRow:
    """(op, path, value) changes, checked against the schema, saved together or not at all."""
    _closed(row)
    data = dict(row.data or {})
    before = data
    edited: list[str] = []
    resized: list[str] = []
    for op, path, value in changes:
        try:
            data = rec_tools.apply(data, op, path, value)  # type: ignore[arg-type]
        except rec_tools.PathError as exc:
            raise AppError(422, "bad_change", str(exc)) from exc
        except ValueError as exc:
            message = f"{path}: that value does not fit this field."
            raise AppError(422, "bad_value", message) from exc
    for op, path, _ in changes:
        old, new = rec_tools.get(before, path), rec_tools.get(data, path)
        if op in ("add", "remove") or (
            isinstance(old, list) and isinstance(new, list) and len(old) != len(new)
        ):
            resized.append(path)
            edited.append(path)
        else:
            edited += _changed(old, new, path) or []
    row.data = data
    _mark(row, edited or [p for _, p, _ in changes], source, resized)
    session.flush()
    _event(
        session,
        bus,
        staff,
        CASE_RECORD_EDITED,
        record_id=row.id,
        source=source,
        paths=sorted(set(edited))[:30],
    )
    return row


def patch_record(
    session: Session, bus: EventBus, staff: Staff, row: CaseRecordRow, partial: dict[str, Any]
) -> CaseRecordRow:
    if not isinstance(partial, dict) or not partial:
        raise AppError(422, "bad_change", "Send the fields to change.")
    changes: list[tuple[str, str, Any]] = []
    for key, value in partial.items():
        for path, leaf in _leaves(value, key):
            changes.append(("set", path, leaf))
    return apply_changes(session, bus, staff, row, changes, "typed")


def on_draft_discarded(event: DomainEvent, session: Session) -> None:
    """The draft made from a case record was deleted: the record can be fixed and handed off
    again, instead of pointing at a card that is gone."""
    if event.discharge_id is None:
        return
    for row in session.scalars(
        select(CaseRecordRow).where(
            CaseRecordRow.discharge_id == event.discharge_id,
            CaseRecordRow.status == CaseRecordStatus.draft,
        )
    ):
        row.discharge_id = None
    session.flush()


def on_approved(bus: EventBus, event: DomainEvent, session: Session) -> None:
    """A discharge made from a case record was approved: the record and upload are done, and
    the retention clock for the photos starts now."""
    if event.discharge_id is None:
        return
    discharge = session.get(Discharge, event.discharge_id)
    if discharge is None or discharge.case_record_id is None:
        return
    row = session.get(CaseRecordRow, discharge.case_record_id)
    if row is None or row.status is CaseRecordStatus.approved:
        return
    row.status = CaseRecordStatus.approved
    row.approved_at = datetime.now(UTC)
    upload = session.get(CaseUpload, row.upload_id)
    if upload is not None:
        upload.status = UploadStatus.approved
    bus.publish(
        session,
        DomainEvent(
            type=CASE_RECORD_APPROVED,
            hospital_id=row.hospital_id,
            discharge_id=discharge.id,
            actor_type=event.actor_type,
            actor_id=event.actor_id,
            payload={"record_id": str(row.id), "upload_id": str(row.upload_id)},
        ),
    )


async def voice_edit(
    session: Session, providers: ProviderRegistry, row: CaseRecordRow, transcript: str
) -> VoiceEditOut:
    """What the doctor said -> proposed changes with before and after. Nothing is saved."""
    _closed(row)
    data = dict(row.data or {})
    result = await run_task(
        providers,
        "edit_case_record",
        EditCaseRecordInput(record=CaseRecord.model_validate(data), transcript=transcript),
    )
    output: EditCaseRecordOutput = result.output
    proposed: list[ProposedChange] = []
    dropped: list[str] = []
    for change in output.changes[:20]:
        try:
            before = rec_tools.get(data, change.path)
        except (rec_tools.PathError, KeyError, IndexError, TypeError):
            before = None
        try:
            after_data = rec_tools.apply(data, change.op, change.path, change.value)
        except ValueError:  # PathError too: a path the record does not have, or a bad value
            dropped.append(change.path)
            continue
        if change.op == "set" and before is not None and before == change.value:
            continue  # already so: nothing to show the doctor, nothing to apply
        target = change.path
        if change.op == "remove" and target.endswith("]"):
            target = target[: target.rindex("[")]  # show the list without the item
            before = rec_tools.get(data, target)
        proposed.append(
            ProposedChange(
                op=change.op,
                path=change.path,
                value=change.value,
                before=before,
                after=rec_tools.get(after_data, target),
            )
        )
        data = after_data  # later changes see earlier ones, as apply will
    not_understood = output.not_understood
    if not proposed and not not_understood:
        not_understood = "Nothing in that matched the record. Type this change instead."
    return VoiceEditOut(changes=proposed, not_understood=not_understood, dropped=dropped)
