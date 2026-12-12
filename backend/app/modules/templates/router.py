import uuid

from fastapi import APIRouter, Depends, Path, Query, Request
from sqlalchemy.orm import Session

from app.ai.registry import run_task
from app.ai.tasks.extract_template.schema import ExtractTemplateInput
from app.core.context import current_doctor, require_staff
from app.core.db import get_session
from app.core.permissions import require
from app.modules.templates import service
from app.modules.templates.schemas import (
    TemplateDraft,
    TemplateExtractRequest,
    TemplateOut,
    TemplateSave,
    TemplateSummary,
)
from app.rules.languages import LANGUAGES

router = APIRouter(
    prefix="/api/v1/templates", tags=["templates"], dependencies=[Depends(require_staff)]
)


@router.get("", response_model=list[TemplateSummary])
def list_templates(session: Session = Depends(get_session)) -> list[TemplateSummary]:
    return service.list_templates(session, current_doctor(session))


@router.post("/extract", response_model=TemplateDraft)
async def extract_template(body: TemplateExtractRequest, request: Request) -> TemplateDraft:
    """Dictated template -> draft with unclear_fields. Nothing is saved."""
    result = await run_task(
        request.app.state.providers,
        "extract_template",
        ExtractTemplateInput(transcript=body.transcript),
    )
    return TemplateDraft(
        template=result.output, source=result.source, needs_review=result.needs_review
    )


@router.get("/{template_id}", response_model=TemplateOut)
def get_template(
    template_id: uuid.UUID,
    version: int | None = Query(default=None, ge=1),
    session: Session = Depends(get_session),
) -> TemplateOut:
    return service.get_template(session, current_doctor(session), template_id, version)


# Any language a template can be translated into: every one but English.
TRANSLATED = "^(" + "|".join(c for c in LANGUAGES if c != "en") + ")$"


@router.post("/{template_id}/translations/{language}/check", response_model=TemplateOut)
def mark_translation_checked(
    template_id: uuid.UUID,
    request: Request,
    language: str = Path(pattern=TRANSLATED),
    version: int | None = Query(default=None, ge=1),
    session: Session = Depends(get_session),
) -> TemplateOut:
    """Record that a native speaker checked this language: who marked it, and when."""
    staff = require(current_doctor(session), "verify_translation")
    return service.mark_checked(
        session, request.app.state.bus, staff, template_id, language, version
    )


@router.post("", response_model=TemplateOut, status_code=201)
def save_template(body: TemplateSave, session: Session = Depends(get_session)) -> TemplateOut:
    return service.save_template(
        session, require(current_doctor(session), "manage_templates"), body
    )
