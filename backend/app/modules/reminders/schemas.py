import uuid
from datetime import datetime
from enum import StrEnum

from pydantic import BaseModel, ConfigDict

from app.core.models import JobStatus


class Schema(BaseModel):
    # Responses always include defaulted fields, so generated TypeScript marks them required.
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)


class ReminderState(StrEnum):
    sent = "sent"
    upcoming = "upcoming"
    not_scheduled = "not_scheduled"  # its time had passed when the patient was discharged
    cancelled = "cancelled"


class TodayReminder(Schema):
    kind: str = "reminder"  # "reminder" (the template's) | "dose" (a medicine dose)
    job_id: uuid.UUID | None = None
    taken: bool = False  # doses only: the patient tapped "Taken"
    day: int
    time: str
    text: str  # in the patient's language (English if no verified translation)
    state: ReminderState
    message_id: uuid.UUID | None
    played: bool


class TodayReminders(Schema):
    recovery_day: int
    language: str
    reminders: list[TodayReminder]


class ScheduledReminder(Schema):
    id: uuid.UUID
    kind: str = "reminder"  # "reminder" | "dose"
    taken_at: datetime | None = None
    day: int
    time: str
    text_en: str
    due_at: datetime
    status: JobStatus
    message_id: uuid.UUID | None


class Adherence(Schema):
    """Doses sent so far and how many the patient marked taken."""

    doses_sent: int
    doses_taken: int
    unscheduled: list[str]  # medicines whose frequency could not be read: check them


class TakenResult(Schema):
    job_id: uuid.UUID
    taken: bool
