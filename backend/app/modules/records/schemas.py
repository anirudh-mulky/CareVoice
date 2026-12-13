import uuid
from datetime import date, datetime
from typing import Literal

from pydantic import Base64Bytes, BaseModel, ConfigDict, Field


class Schema(BaseModel):
    # Responses always include defaulted fields, so generated TypeScript marks them required.
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)


class CareDoctor(Schema):
    """One of the patient's doctors: whoever treated them on any of their stays."""

    name: str
    specialty: str | None = None
    qualifications: str | None = None
    branch: str | None = None
    current: bool = False  # the doctor of the stay this link belongs to


class PagePhoto(Schema):
    """One photographed page of a stay's discharge summary. Its file is the post's file."""

    id: uuid.UUID
    n: int
    content_type: str


class Stay(Schema):
    discharge_id: uuid.UUID
    discharged_on: date
    name: str
    doctor: str
    medicines: list[str] = Field(default_factory=list)
    care_card: str | None = None  # what was sent to the patient for this stay
    care_card_language: str | None = None
    summary_pages: list[PagePhoto] = Field(default_factory=list)


class FileInfo(Schema):
    name: str
    content_type: str
    size_bytes: int


class Update(Schema):
    """Something a doctor sent: a profile post, or a reply or remedy from the chat."""

    id: uuid.UUID
    source: str  # post | message
    at: datetime
    doctor: str
    text: str | None = None  # in the patient's language when we have it
    text_en: str | None = None
    language: str
    file: FileInfo | None = None


class PatientRecords(Schema):
    patient_name: str
    uhid: str | None
    doctors: list[CareDoctor]
    updates: list[Update]  # newest first
    stays: list[Stay]  # newest first


class NewFile(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    content_base64: str


class NewPost(BaseModel):
    """What the doctor presses Send on. In English; translated for the patient."""

    text: str = Field(default="", max_length=2000)
    file: NewFile | None = None


class StaffStay(Schema):
    discharge_id: uuid.UUID
    discharged_on: date
    name: str
    doctor: str
    summary_pages: list[PagePhoto] = Field(default_factory=list)


class SummaryPhoto(BaseModel):
    content_type: Literal["image/jpeg", "image/png", "image/webp", "application/pdf"]
    data: Base64Bytes


class SummaryPhotos(BaseModel):
    """The pages of the signed discharge summary, in order. They replace any saved before."""

    pages: list[SummaryPhoto] = Field(min_length=1, max_length=15)


class StaffProfile(Schema):
    patient_name: str
    uhid: str | None
    can_post: bool
    posts: list[Update]  # newest first
    stays: list[StaffStay]
