import uuid
from typing import Literal

from fastapi import APIRouter, Depends, Header, Query, Request
from fastapi.responses import PlainTextResponse
from sqlalchemy.orm import Session

from app.core.context import current_doctor, require_staff
from app.core.db import get_session
from app.core.errors import AppError
from app.core.models import DischargeStatus
from app.core.permissions import in_scope, require
from app.core.ratelimit import limit
from app.modules.discharges import handoff, service
from app.modules.discharges.brief import RecoveryBrief, build_brief
from app.modules.discharges.schemas import (
    ApproveIn,
    ApproveResult,
    CaseHandOff,
    DischargeCard,
    DischargeListItem,
    DischargeOut,
    ExtractRequest,
    ExtractResponse,
    SummaryPages,
    TemplateOption,
)

router = APIRouter(
    prefix="/api/v1/discharges",
    tags=["discharges"],
    dependencies=[Depends(require_staff), Depends(in_scope)],
)
# The capture module's case records end here, so the module rule holds: capture never imports
# this module's service, and the draft is made with the same checks as every other draft.
case_router = APIRouter(
    prefix="/api/v1", tags=["discharges"], dependencies=[Depends(require_staff)]
)


@router.post("/extract", response_model=ExtractResponse)
async def extract_discharge(
    body: ExtractRequest, request: Request, session: Session = Depends(get_session)
) -> ExtractResponse:
    """The doctor's spoken sentence -> a draft card with unclear fields. Nothing is saved."""
    staff = require(current_doctor(session), "prepare_discharge")
    return await service.extract(session, staff, request.app.state.providers, body.transcript)


@router.post(
    "/summary",
    response_model=ExtractResponse,
    openapi_extra={
        "requestBody": {
            "required": True,
            "content": {
                kind: {"schema": {"type": "string", "format": "binary"}}
                for kind in ("image/jpeg", "image/png", "image/webp", "application/pdf")
            }
            | {"text/plain": {"schema": {"type": "string"}}},
        }
    },
)
async def extract_from_summary(
    request: Request, session: Session = Depends(get_session)
) -> ExtractResponse:
    """The signed discharge summary -> a draft card. Send a photo (JPEG, PNG), a PDF or the
    summary's text as the raw request body. Nothing is saved; staff check and approve."""
    limit(request, "summary", 12, 60)
    declared = int(request.headers.get("content-length") or 0)
    if declared > 10_000_000:
        raise AppError(413, "document_too_large", "The file is too large (10 MB at most).")
    staff = require(current_doctor(session), "prepare_discharge")
    data = await request.body()
    return await service.extract_summary(
        session,
        staff,
        request.app.state.providers,
        data,
        request.headers.get("content-type", ""),
    )


@router.post("/summary/pages", response_model=ExtractResponse)
async def extract_from_summary_pages(
    body: SummaryPages, request: Request, session: Session = Depends(get_session)
) -> ExtractResponse:
    """Every page of a multi-page summary at once (photos or PDFs, in order) -> one draft card.
    The phone collects all the pages first; nothing is read until the last one is in."""
    limit(request, "summary", 12, 60)
    if int(request.headers.get("content-length") or 0) > 40_000_000:
        raise AppError(
            413, "document_too_large", "The pages are too large together (30 MB at most)."
        )
    staff = require(current_doctor(session), "prepare_discharge")
    pages: list[tuple[bytes, str]] = [(p.data, p.content_type) for p in body.pages]
    return await service.extract_summary_pages(session, staff, request.app.state.providers, pages)


@router.get("/summary/sample", response_class=PlainTextResponse)
def sample_summary() -> PlainTextResponse:
    """A synthetic printed discharge summary to print and photograph, or to read as text."""
    return PlainTextResponse(service.SAMPLE_SUMMARY.read_text("utf-8"))


@router.get("/templates", response_model=list[TemplateOption])
def discharge_templates(session: Session = Depends(get_session)) -> list[TemplateOption]:
    """Templates the card's template picker offers (latest version of each)."""
    return service.template_options(session, current_doctor(session).hospital_id)


@router.post("", response_model=DischargeOut, status_code=201)
def create_draft(card: DischargeCard, session: Session = Depends(get_session)) -> DischargeOut:
    staff = require(current_doctor(session), "prepare_discharge")
    return service.create_draft(session, staff, card)


@router.patch("/{discharge_id}", response_model=DischargeOut)
def update_draft(
    discharge_id: uuid.UUID, card: DischargeCard, session: Session = Depends(get_session)
) -> DischargeOut:
    staff = require(current_doctor(session), "prepare_discharge")
    return service.update_draft(session, staff, discharge_id, card)


@router.delete("/{discharge_id}", status_code=204)
def discard_draft(
    discharge_id: uuid.UUID, request: Request, session: Session = Depends(get_session)
) -> None:
    """Delete a draft that was never sent. Kept in the database; gone from every list."""
    staff = require(current_doctor(session), "prepare_discharge")
    service.discard_draft(session, request.app.state.bus, staff, discharge_id)


@router.post("/{discharge_id}/approve", response_model=ApproveResult)
def approve_discharge(
    discharge_id: uuid.UUID,
    request: Request,
    session: Session = Depends(get_session),
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key", max_length=200),
    body: ApproveIn | None = None,
) -> ApproveResult:
    """Blocked while unclear fields remain, or until the patient's consent is recorded.
    Repeating it (double tap) never sends twice."""
    return service.approve(
        session,
        require(current_doctor(session), "approve_send"),
        request.app.state.bus,
        discharge_id,
        consent=body or ApproveIn(),
        consent_version=request.app.state.settings.consent_version,
    )


@router.get("", response_model=list[DischargeListItem])
def list_discharges(
    request: Request,
    status: DischargeStatus | None = Query(default=None),
    q: str | None = Query(default=None, max_length=100, description="Search by patient name"),
    view: Literal["mine", "department", "ward", "branch", "org"] | None = Query(
        default=None, description="Whose patients; empty: the person's default view"
    ),
    branch_id: uuid.UUID | None = Query(default=None),
    department_id: uuid.UUID | None = Query(default=None),
    session: Session = Depends(get_session),
) -> list[DischargeListItem]:
    """Dashboard list: alerts first, filter by status, search by name or UHID. Only the
    discharges the signed-in person may see (core/permissions.py)."""
    return service.list_discharges(
        session,
        current_doctor(session),
        status,
        q,
        close_grace_days=request.app.state.settings.close_prompt_days_after_follow_up,
        view=view,
        branch_id=branch_id,
        department_id=department_id,
    )


@router.get("/{discharge_id}", response_model=DischargeOut)
def get_discharge(discharge_id: uuid.UUID, session: Session = Depends(get_session)) -> DischargeOut:
    return service.get_discharge(session, current_doctor(session), discharge_id)


@router.get("/{discharge_id}/brief", response_model=RecoveryBrief)
def recovery_brief(
    discharge_id: uuid.UUID, session: Session = Depends(get_session)
) -> RecoveryBrief:
    """What happened at home, in English, for the doctor at the follow-up visit (about 30 s
    read aloud). Built from the record only, never by an LLM."""
    staff = current_doctor(session)
    discharge = service.load(session, staff, discharge_id)
    return build_brief(session, discharge)


@case_router.post("/case-records/{record_id}/to-discharge", response_model=CaseHandOff)
def case_record_to_discharge(
    record_id: uuid.UUID, request: Request, session: Session = Depends(get_session)
) -> CaseHandOff:
    """The case record's Patient fields -> a draft care card. The usual review, consent and
    approval follow; nothing reaches the patient before approval."""
    return handoff.to_draft(session, request.app.state.bus, current_doctor(session), record_id)
