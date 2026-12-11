from fastapi import APIRouter, Depends, Query, Request
from fastapi.responses import Response
from sqlalchemy.orm import Session

from app.core.context import current_doctor, require_staff
from app.core.db import get_session
from app.core.errors import AppError
from app.core.patient_access import resolve_token
from app.core.ratelimit import limit
from app.modules.voice import service
from app.modules.voice.schemas import SpeakIn, TranscriptOut

router = APIRouter(prefix="/api/v1/voice", tags=["voice"], dependencies=[Depends(require_staff)])
patient_router = APIRouter(prefix="/api/v1/patient", tags=["patient"])


async def _transcribe(request: Request, lang: str | None, who: str) -> TranscriptOut:
    settings = request.app.state.settings
    limit(request, "voice", settings.voice_rate_per_minute, 60, who)
    if int(request.headers.get("content-length") or 0) > settings.report_audio_max_bytes:
        raise AppError(413, "audio_too_large", "The recording is too long.")
    body = await request.body()
    if len(body) > settings.report_audio_max_bytes:
        raise AppError(413, "audio_too_large", "The recording is too long.")
    text, language, confidence = await service.transcribe(
        request.app.state.providers, settings, body, request.headers.get("content-type", ""), lang
    )
    return TranscriptOut(text=text, language=language, confidence=confidence)


@router.post("/transcribe", response_model=TranscriptOut)
async def transcribe(
    request: Request, lang: str | None = Query(default=None, max_length=8)
) -> TranscriptOut:
    """Staff: raw audio body (audio/webm, max 2 MB) -> text, language, confidence.

    Signed-in staff only. Real mode only; in demo mode this answers 409 browser_speech.
    """
    return await _transcribe(request, lang, f"staff:{request.state.staff.id}")


@patient_router.post("/{token}/transcribe", response_model=TranscriptOut)
async def patient_transcribe(
    token: str, request: Request, lang: str | None = Query(default=None, max_length=8)
) -> TranscriptOut:
    """Patient: the same, only through a valid patient link."""
    with request.app.state.db.session() as session:
        resolve_token(session, token)
    return await _transcribe(request, lang, f"link:{token[:12]}")


@router.post(
    "/speak",
    response_class=Response,
    responses={200: {"content": {"audio/mpeg": {}}}},
)
async def staff_speak(
    body: SpeakIn, request: Request, session: Session = Depends(get_session)
) -> Response:
    """Staff: the same cached voice the patient hears (e.g. the card preview before approval)."""
    staff = current_doctor(session)
    limit(request, "speak", request.app.state.settings.voice_rate_per_minute * 3, 60, str(staff.id))
    audio, cached = await service.speak(
        request.app.state.providers, request.app.state.settings, body.text, body.language
    )
    return Response(
        content=audio,
        media_type="audio/mpeg",
        headers={
            "Cache-Control": "private, max-age=86400",
            "X-Audio-Cache": "hit" if cached else "miss",
        },
    )


@patient_router.post(
    "/{token}/speak",
    response_class=Response,
    responses={200: {"content": {"audio/mpeg": {}}}},
)
async def speak(
    token: str, body: SpeakIn, request: Request, session: Session = Depends(get_session)
) -> Response:
    """Spoken audio (MP3) for text on the patient's screen, cached per text and language.

    Only through a valid patient link, so the provider can't be used by anyone else.
    """
    resolve_token(session, token)
    limit(request, "speak", request.app.state.settings.voice_rate_per_minute * 3, 60, token[:12])
    audio, cached = await service.speak(
        request.app.state.providers, request.app.state.settings, body.text, body.language
    )
    return Response(
        content=audio,
        media_type="audio/mpeg",
        headers={
            "Cache-Control": "private, max-age=86400",
            "X-Audio-Cache": "hit" if cached else "miss",
        },
    )
