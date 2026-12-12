import uuid

from fastapi import APIRouter, Depends, Request, Response
from sqlalchemy.orm import Session

from app.core.context import current_doctor, demo_doctor, require_staff
from app.core.db import get_session
from app.core.patient_access import resolve_token
from app.core.permissions import in_scope, require
from app.core.ratelimit import limit
from app.modules.delivery import push, service
from app.modules.delivery.schemas import (
    CardPreview,
    ChatMessage,
    DemoPatientLink,
    LanguageChange,
    LanguageOut,
    PatientHome,
    PatientLink,
    PushEndpointIn,
    PushKey,
    PushSubscriptionIn,
)

# Patient and carer pages: no login, the link token is the key.
patient_router = APIRouter(prefix="/api/v1/patient", tags=["patient"])
# Staff: share links for an approved discharge.
staff_router = APIRouter(
    prefix="/api/v1/delivery",
    tags=["delivery"],
    dependencies=[Depends(require_staff), Depends(in_scope)],
)
demo_router = APIRouter(prefix="/api/v1/delivery", tags=["demo"])


@patient_router.get("/{token}/push", response_model=PushKey)
def push_key(request: Request, token: str, session: Session = Depends(get_session)) -> PushKey:
    """The key the browser needs to subscribe; None hides "Turn on reminders"."""
    resolve_token(session, token)
    settings = request.app.state.settings
    on = request.app.state.channels.get("webpush") is not None
    return PushKey(public_key=settings.vapid_public_key if on else None)


@patient_router.post("/{token}/push", status_code=204)
def push_subscribe(
    request: Request, token: str, body: PushSubscriptionIn, session: Session = Depends(get_session)
) -> Response:
    access = resolve_token(session, token)
    limit(request, "push", 10, 3600, extra=token)
    push.subscribe(session, request.app.state.bus, access, body)
    return Response(status_code=204)


@patient_router.delete("/{token}/push", status_code=204)
def push_unsubscribe(
    request: Request, token: str, body: PushEndpointIn, session: Session = Depends(get_session)
) -> Response:
    access = resolve_token(session, token)
    push.unsubscribe(session, request.app.state.bus, access, body.endpoint)
    return Response(status_code=204)


@patient_router.get("/{token}", response_model=PatientHome)
async def patient_home(
    token: str, request: Request, session: Session = Depends(get_session)
) -> PatientHome:
    """Patient home: the care card in their language, red flags first."""
    access = resolve_token(session, token)
    return await service.patient_home(
        session,
        request.app.state.providers,
        access,
        demo=request.app.state.settings.demo_endpoints,
        bus=request.app.state.bus,
    )


@patient_router.get("/{token}/messages", response_model=list[ChatMessage])
def patient_messages(
    token: str, request: Request, session: Session = Depends(get_session)
) -> list[ChatMessage]:
    """The WhatsApp-style chat for this care episode (same for patient and carer)."""
    return service.chat(session, request.app.state.providers, resolve_token(session, token))


@patient_router.post("/{token}/messages/{message_id}/played", status_code=204)
def message_played(
    token: str, message_id: uuid.UUID, request: Request, session: Session = Depends(get_session)
) -> Response:
    """Record that a voice note was played (families replaying is a pilot success measure)."""
    service.mark_played(session, request.app.state.bus, resolve_token(session, token), message_id)
    return Response(status_code=204)


@patient_router.put("/{token}/language", response_model=LanguageOut)
def change_language(
    token: str, body: LanguageChange, request: Request, session: Session = Depends(get_session)
) -> LanguageOut:
    """Wrong language? The patient (or carer) taps or says theirs; the app switches."""
    access = resolve_token(session, token)
    code = service.change_language(
        session,
        request.app.state.bus,
        access,
        body.language,
        body.spoken,
        request.app.state.providers,
    )
    return LanguageOut(language=code)


@staff_router.post("/discharges/{discharge_id}/links", response_model=list[PatientLink])
def share_links(
    discharge_id: uuid.UUID, session: Session = Depends(get_session)
) -> list[PatientLink]:
    """Fresh patient and carer links for an approved discharge (old links keep working)."""
    staff = require(current_doctor(session), "resend_link")
    return service.issue_links(session, staff.hospital_id, discharge_id)


@staff_router.get("/discharges/{discharge_id}/preview", response_model=CardPreview)
async def preview_card(
    discharge_id: uuid.UUID, request: Request, session: Session = Depends(get_session)
) -> CardPreview:
    """What the patient will see and hear, in their language, before approval (nothing sent)."""
    hospital = current_doctor(session).hospital_id
    return await service.preview(
        session, request.app.state.providers, hospital, discharge_id, request.app.state.bus
    )


@demo_router.get("/demo-links", response_model=list[DemoPatientLink])
def demo_links(session: Session = Depends(get_session)) -> list[DemoPatientLink]:
    """Demo only: links for every sent discharge, for the patient picker."""
    return service.demo_links(session, demo_doctor(session).hospital_id)
