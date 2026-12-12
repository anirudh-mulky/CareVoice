import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field

from app.core.models import ActorType, DischargeStatus, MessageDirection, MessageKind


class Schema(BaseModel):
    # Responses always include defaulted fields, so generated TypeScript marks them required.
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)


class CareMedicine(Schema):
    name: str
    instructions: str


class CareExtra(Schema):
    text: str
    translated: bool


class CardLabels(Schema):
    medicines: str
    do: str
    dont: str
    extras: str


class CareCard(Schema):
    """The care card in the patient's language, red flags first."""

    language: str  # the language the card is shown in
    translated: bool  # false -> no verified translation yet, shown in English
    # true -> translated, but some lines changed since and are shown in English for now
    partly_translated: bool = False
    # Set when the card was translated automatically and nobody has checked it yet: a short
    # note in the patient's language, shown above the card.
    machine_note: str | None = None
    title: str
    greeting: str
    red_flags_title: str
    red_flags: list[str]
    medicines: list[CareMedicine] = Field(default_factory=list)
    dos: list[str] = Field(default_factory=list)
    donts: list[str] = Field(default_factory=list)
    extras: list[CareExtra] = Field(default_factory=list)
    follow_up: str | None = None
    labels: CardLabels


class Viewer(Schema):
    type: ActorType  # patient or carer
    name: str


class HospitalInfo(Schema):
    name: str
    phone: str | None
    # True on the demo deploy: the number is a placeholder, shown with a "demo number" label.
    demo_number: bool = False


class PatientHome(Schema):
    patient_name: str
    viewer: Viewer
    language: str  # the care card's language (English when no verified translation)
    ui_language: str  # the viewer's chosen language, for buttons, voice and messages
    hospital: HospitalInfo
    status: DischargeStatus
    recovery_day: int
    card: CareCard


class ChatMessage(Schema):
    id: uuid.UUID
    direction: MessageDirection
    kind: MessageKind
    text: str
    text_en: str | None
    language: str
    audio_url: str | None
    played_at: datetime | None
    created_at: datetime


class PatientLink(Schema):
    recipient_type: ActorType
    name: str
    relation: str | None = None
    language: str
    url: str
    phone: str | None = None  # where the hospital would send it (WhatsApp/SMS)


class DemoPatientLink(Schema):
    patient_name: str
    template_name: str
    language: str
    status: DischargeStatus
    links: list[PatientLink]


class LanguageChange(BaseModel):
    """Tap a language (language="hi") or say it (spoken="Hindi" / "ಹಿಂದಿ")."""

    language: str | None = None
    spoken: str | None = Field(default=None, max_length=100)


class LanguageOut(Schema):
    language: str


class CardPreview(Schema):
    """What the patient will see and hear, before the doctor approves."""

    card: CareCard
    spoken: str  # the voice note's text, in the card's language


class PushKey(Schema):
    """The server's public web push key; None when web push is off on this server."""

    public_key: str | None


class PushKeys(Schema):
    p256dh: str = Field(min_length=10, max_length=200)
    auth: str = Field(min_length=8, max_length=100)


class PushSubscriptionIn(Schema):
    """What the browser's PushManager.subscribe() returns, as JSON."""

    endpoint: str = Field(pattern=r"^https://", max_length=1000)
    keys: PushKeys


class PushEndpointIn(Schema):
    endpoint: str = Field(max_length=1000)
