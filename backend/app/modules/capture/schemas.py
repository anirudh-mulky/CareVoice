import uuid
from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, Field

from app.core.models import CaseRecordStatus, PageStatus, UploadStatus


class PageOut(BaseModel):
    id: uuid.UUID  # changes when a page is retaken: use it to refresh a thumbnail
    n: int
    kind: str  # image / pdf / text (a demo page with no photo)
    content_type: str
    status: PageStatus
    size: int
    error: str | None = None
    has_file: bool  # False once the photo is deleted (the text read from it stays)


class UploadOut(BaseModel):
    id: uuid.UUID
    status: UploadStatus
    pages: list[PageOut]
    record_id: uuid.UUID | None = None
    error: str | None = None
    created_by: str
    created_at: datetime
    capture_url: str  # where the phone adds pages: /doctor/capture/<id>
    max_pages: int


class PageAdded(BaseModel):
    n: int


class PageOrder(BaseModel):
    order: list[int] = Field(min_length=1, max_length=50)  # the old page numbers, new order


Provenance = int | Literal["dictation", "typed", "template"]


class CaseRecordOut(BaseModel):
    id: uuid.UUID
    upload_id: uuid.UUID
    status: CaseRecordStatus
    record: dict[str, Any]
    provenance: dict[str, Provenance]
    unclear_fields: list[str]
    required_missing: list[str]  # required paths still empty: approval waits for these
    hints: dict[str, str]  # path -> what to check
    pages: list[PageOut]
    discharge_id: uuid.UUID | None = None
    approved_at: datetime | None = None
    photos_deleted_at: datetime | None = None
    updated_at: datetime


class Change(BaseModel):
    op: Literal["set", "add", "remove"]
    path: str = Field(min_length=1, max_length=120)
    value: Any = None


class ProposedChange(Change):
    before: Any = None
    after: Any = None


class VoiceEditIn(BaseModel):
    transcript: str = Field(min_length=1, max_length=2000)


class VoiceEditOut(BaseModel):
    changes: list[ProposedChange]
    not_understood: str | None = None
    dropped: list[str] = Field(default_factory=list)  # paths the record does not have


class ApplyIn(BaseModel):
    changes: list[Change] = Field(min_length=1, max_length=20)


class Column(BaseModel):
    path: str
    label: str
    kind: Literal["text", "longtext", "number", "date", "datetime", "bool", "choice"]
    options: list[str] | None = None


class RecordField(BaseModel):
    path: str
    label: str
    kind: Literal[
        "text", "longtext", "number", "date", "datetime", "bool", "choice", "list", "table"
    ]
    options: list[str] | None = None
    columns: list[Column] | None = None


class RecordSection(BaseModel):
    title: str
    audience: Literal["patient", "staff"]
    fields: list[RecordField]
