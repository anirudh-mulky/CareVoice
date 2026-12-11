import uuid

from fastapi import APIRouter, Depends, Header, Query, Request
from fastapi.responses import PlainTextResponse
from sqlalchemy.orm import Session

from app.core.context import current_doctor, require_staff
from app.core.db import get_session
from app.core.errors import AppError
from app.core.models import DischargeStatus
from app.core.ratelimit import limit
from app.modules.discharges import service
from app.modules.discharges.brief import RecoveryBrief, build_brief
from app.modules.discharges.schemas import (
    ApproveIn,
    ApproveResult,
    DischargeCard,
    DischargeListItem,
    DischargeOut,
    ExtractRequest,
    ExtractResponse,
    TemplateOption,
)

router = APIRouter(
    prefix="/api/v1/discharges", tags=["discharges"], dependencies=[Depends(require_staff)]
)


@router.post("/extract", response_model=ExtractResponse)
async def extract_discharge(
    body: ExtractRequest, request: Request, session: Session = Depends(get_session)
) -> ExtractResponse:
    """The doctor's spoken sentence -> a draft card with unclear fields. Nothing is saved."""
    staff = current_doctor(session)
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
    staff = current_doctor(session)
    data = await request.body()
    return await service.extract_summary(
        session,
        staff,
        request.app.state.providers,
        data,
        request.headers.get("content-type", ""),
    )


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
    return service.create_draft(session, current_doctor(session), card)


@router.patch("/{discharge_id}", response_model=DischargeOut)
def update_draft(
    discharge_id: uuid.UUID, card: DischargeCard, session: Session = Depends(get_session)
) -> DischargeOut:
    return service.update_draft(session, current_doctor(session), discharge_id, card)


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
        current_doctor(session),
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
    session: Session = Depends(get_session),
) -> list[DischargeListItem]:
    """Dashboard list: alerts first, filter by status, search by name."""
    return service.list_discharges(
        session,
        current_doctor(session),
        status,
        q,
        close_grace_days=request.app.state.settings.close_prompt_days_after_follow_up,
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
