from pydantic import BaseModel, ConfigDict, Field

from app.core.models import ActorType


class Schema(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)


class PhoneIn(BaseModel):
    phone: str = Field(min_length=10, max_length=20)


class CodeIn(PhoneIn):
    code: str = Field(min_length=4, max_length=8)


class CodeSent(Schema):
    sent: bool
    demo: bool  # the demo code is shown on screen; nothing was sent


class MyLink(Schema):
    """One care link this phone belongs to (a family phone can be patient and carer)."""

    recipient_type: ActorType
    name: str  # who is signing in
    patient_name: str
    relation: str | None = None
    url: str
