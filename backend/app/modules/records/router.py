import uuid
from urllib.parse import quote

from fastapi import APIRouter, Depends, Request, Response
from sqlalchemy.orm import Session

from app.core.context import current_doctor, require_staff
from app.core.db import get_session
from app.core.patient_access import resolve_token
from app.core.permissions import in_scope
from app.core.ratelimit import limit
from app.core.storage import DocumentStore
from app.modules.records import service
from app.modules.records.schemas import (
    NewPost,
    PatientRecords,
    StaffProfile,
    SummaryPhotos,
    Update,
)

# The patient's own link is the key; no login.
patient_router = APIRouter(prefix="/api/v1/patient", tags=["patient"])
staff_router = APIRouter(
    prefix="/api/v1/records",
    tags=["records"],
    dependencies=[Depends(require_staff), Depends(in_scope)],
)


def _store(request: Request) -> DocumentStore:
    store: DocumentStore = request.app.state.records_store
    return store


def _file(found: tuple[bytes, str, str]) -> Response:
    data, content_type, name = found
    return Response(
        data,
        media_type=content_type,
        headers={
            "Content-Disposition": f"inline; filename*=UTF-8''{quote(name)}",
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": "private, no-store",
        },
    )


@patient_router.get("/{token}/records", response_model=PatientRecords)
def my_records(token: str, session: Session = Depends(get_session)) -> PatientRecords:
    """The patient's profile: their doctors, what the doctors sent, and every stay."""
    return service.patient_records(session, resolve_token(session, token))


@patient_router.get("/{token}/records/files/{post_id}", response_class=Response)
def my_file(
    token: str, post_id: uuid.UUID, request: Request, session: Session = Depends(get_session)
) -> Response:
    access = resolve_token(session, token)
    return _file(service.patient_file(session, _store(request), access, post_id))


@staff_router.get("/discharges/{discharge_id}", response_model=StaffProfile)
def profile(discharge_id: uuid.UUID, session: Session = Depends(get_session)) -> StaffProfile:
    return service.staff_profile(session, current_doctor(session), discharge_id)


@staff_router.post("/discharges/{discharge_id}/posts", response_model=Update, status_code=201)
async def add_post(
    discharge_id: uuid.UUID,
    body: NewPost,
    request: Request,
    session: Session = Depends(get_session),
) -> Update:
    """Send a note and/or a file to the patient's profile. Doctors only."""
    limit(request, "records", 30, 60)
    return await service.add_post(
        session,
        request.app.state.bus,
        _store(request),
        request.app.state.providers,
        current_doctor(session),
        discharge_id,
        body,
        request.app.state.settings.upload_max_page_bytes,
    )


@staff_router.put("/discharges/{discharge_id}/summary-pages", status_code=204)
def save_summary_pages(
    discharge_id: uuid.UUID,
    body: SummaryPhotos,
    request: Request,
    session: Session = Depends(get_session),
) -> Response:
    """Keep the photographed pages of the signed summary with this stay.

    The patient sees them on their profile once the discharge is approved."""
    limit(request, "records", 30, 60)
    service.save_summary_pages(
        session,
        request.app.state.bus,
        _store(request),
        current_doctor(session),
        discharge_id,
        [(p.data, p.content_type) for p in body.pages],
        request.app.state.settings.upload_max_page_bytes,
    )
    return Response(status_code=204)


@staff_router.get("/discharges/{discharge_id}/posts/{post_id}/file", response_class=Response)
def post_file(
    discharge_id: uuid.UUID,
    post_id: uuid.UUID,
    request: Request,
    session: Session = Depends(get_session),
) -> Response:
    staff = current_doctor(session)
    return _file(service.staff_file(session, _store(request), staff, discharge_id, post_id))


@staff_router.delete("/discharges/{discharge_id}/posts/{post_id}", status_code=204)
def withdraw_post(
    discharge_id: uuid.UUID,
    post_id: uuid.UUID,
    request: Request,
    session: Session = Depends(get_session),
) -> Response:
    service.withdraw(
        session,
        request.app.state.bus,
        _store(request),
        current_doctor(session),
        discharge_id,
        post_id,
    )
    return Response(status_code=204)
