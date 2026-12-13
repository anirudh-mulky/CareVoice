from fastapi import APIRouter, Depends, Request
from sqlalchemy.orm import Session

from app.core.db import get_session
from app.core.ratelimit import limit
from app.modules.patient_login import service
from app.modules.patient_login.schemas import CodeIn, CodeSent, MyLink, PhoneIn

router = APIRouter(prefix="/api/v1/patient-login", tags=["patient"])


@router.post("/code", response_model=CodeSent)
def send_code(body: PhoneIn, request: Request) -> CodeSent:
    """Step 1: the patient types their phone number and gets a one-time code."""
    limit(request, "otp-send", 5, 600, extra=service.digits(body.phone))
    demo = service.request_code(request.app.state.settings, body.phone)
    return CodeSent(sent=True, demo=demo)


@router.post("/verify", response_model=list[MyLink])
def verify_code(
    body: CodeIn, request: Request, session: Session = Depends(get_session)
) -> list[MyLink]:
    """Step 2: the right code returns this phone's own care link(s), and nothing else."""
    limit(request, "otp-verify", 10, 600, extra=service.digits(body.phone))
    return service.verify(
        session, request.app.state.bus, request.app.state.settings, body.phone, body.code
    )
