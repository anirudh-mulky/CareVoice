import uuid
from datetime import date, datetime
from typing import Literal

from pydantic import Base64Bytes, BaseModel, ConfigDict, Field

from app.core.contacts import Contact
from app.core.models import DischargeStatus, ReportType


class Schema(BaseModel):
    # Responses always include defaulted fields, so generated TypeScript marks them required.
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)


class DischargeCard(Schema):
    """The editable card the doctor sees. Every field may still be empty while drafting."""

    patient_name: str | None = Field(default=None, max_length=200)
    age: int | None = Field(default=None, ge=0, le=120)
    template_id: uuid.UUID | None = None
    template_name: str | None = None
    side: Literal["right", "left", "both"] | None = None
    language: str | None = None
    carer_phone: str | None = Field(default=None, max_length=32)
    # The patient's own number, so the doctor can call the patient first, not only the carer.
    patient_phone: str | None = Field(default=None, max_length=32)
    extra_instructions: list[str] = Field(default_factory=list)
    # Dictated medicine names the doctor confirmed although the app does not know them.
    checked_medicines: list[str] = Field(default_factory=list)
    # Where the card came from: the doctor's dictation, or the signed discharge summary.
    source: Literal["dictation", "summary"] = "dictation"
    diagnosis: str | None = Field(default=None, max_length=500)
    # None: not recorded yet (a card from a summary cannot be approved so); []: none known.
    allergies: list[str] | None = None
    conditions: list[str] = Field(default_factory=list)  # e.g. diabetes, on blood thinners
    # Staff checked with the doctor that the lines naming an allergen are safe to send.
    allergy_checked: bool = False
    summary_text: str | None = Field(default=None, max_length=20000)
    # The admission. Empty: the preparer's own ward and, for a doctor, themselves.
    uhid: str | None = Field(default=None, max_length=16)  # the patient's number for life
    ward_id: uuid.UUID | None = None
    consultant_id: uuid.UUID | None = None
    bed: str | None = Field(default=None, max_length=10)
    admitted_on: date | None = None


class Placement(Schema):
    """Where the patient was admitted and who looks after them, as the record shows it."""

    uhid: str | None = None
    branch: str | None = None
    branch_code: str | None = None
    department: str | None = None
    ward: str | None = None
    ward_phone: str | None = None
    bed: str | None = None
    ip_number: str | None = None
    admitted_on: date | None = None
    consultant: str | None = None
    prepared_by: str | None = None


class FieldHint(Schema):
    """Why a field is unclear, shown under it. can_confirm: the doctor may tick "Name checked"."""

    message: str
    suggestion: str | None = None
    misheard: str | None = None  # the dictated word the suggestion replaces
    medicine_name: str | None = None
    can_confirm: bool = False


class ApproveIn(Schema):
    """Consent, recorded when the doctor approves (DPDP: clear consent for health data and voice).

    Needed once per patient; later discharges reuse it unless the consent wording changed."""

    consent_by: Literal["patient", "carer"] | None = None
    consent_method: Literal["spoken", "ticked"] | None = None


class ExtractRequest(Schema):
    transcript: str = Field(min_length=1, max_length=5000)


class SummaryPage(Schema):
    content_type: Literal["image/jpeg", "image/png", "image/webp", "application/pdf"]
    data: Base64Bytes  # the page's file, base64-encoded


class SummaryPages(Schema):
    """Every page of one discharge summary, in order: read together into one card."""

    pages: list[SummaryPage] = Field(min_length=1, max_length=10)


class PatientRef(Schema):
    id: uuid.UUID
    name: str
    age: int | None
    preferred_language: str
    consented: bool = False  # consent already on file: approval needs no new answer


class ExtractResponse(Schema):
    transcript: str
    card: DischargeCard
    unclear_fields: list[str]
    matched_patient: PatientRef | None = None
    hints: dict[str, FieldHint] = Field(default_factory=dict)
    source: str
    needs_review: bool
    # Read from a snapped summary: how it was read, and what staff should look at.
    read_via: Literal["dictation", "text", "pdf_text", "photo", "case_record"] = "dictation"
    notes: list[str] = Field(default_factory=list)


class DischargeOut(Schema):
    id: uuid.UUID
    status: DischargeStatus
    card: DischargeCard
    unclear_fields: list[str]
    hints: dict[str, FieldHint] = Field(default_factory=dict)
    patient: PatientRef
    template_version: int
    discharged_on: date
    recovery_day: int
    approved_at: datetime | None
    created_at: datetime
    contacts: list[Contact] = Field(default_factory=list)  # who to call, the patient first
    placement: Placement = Field(default_factory=Placement)
    # Care days over (or closed) with no open alert: the doctor may remove the patient.
    can_remove: bool = False
    removed_at: datetime | None = None


class DischargeListItem(Schema):
    id: uuid.UUID
    status: DischargeStatus
    patient_name: str
    age: int | None
    language: str
    template_name: str
    discharged_on: date
    recovery_day: int
    approved_at: datetime | None
    new_reports: int = 0  # confirmed reports the doctor has not opened
    latest_report_id: uuid.UUID | None = None
    latest_report_type: ReportType | None = None
    # Sent, no teach-back or report yet, and nobody has played the care card's voice note.
    card_unheard: bool = False
    # Open alerts: when the alert came in, its report, and whether the doctor has opened it.
    alert_since: datetime | None = None
    alert_report_id: uuid.UUID | None = None
    alert_opened: bool = False
    # Nobody opened it in time: "other_doctors", then "ward" (see outcomes/escalation.py).
    alert_escalated_to: str | None = None
    # "Escalated to Ophthalmology doctors at Jayanagar: Dr. Meera Iyer, Dr. Arjun Shetty"
    alert_escalated_text: str | None = None
    # Past the follow-up visit with nothing open: the dashboard suggests closing the episode.
    ready_to_close: bool = False
    # Care days over (or closed) with no open alert: "Remove patient" is offered.
    can_remove: bool = False
    uhid: str | None = None
    branch_code: str | None = None
    ward: str | None = None
    bed: str | None = None
    consultant: str | None = None


class TemplateOption(Schema):
    id: uuid.UUID
    version: int
    name: str
    condition: str
    # Languages whose translation no native speaker has checked yet (shown before approval).
    unchecked_languages: list[str] = Field(default_factory=list)


ApproveOutcome = Literal["approved", "already_approved"]


class ApproveResult(Schema):
    outcome: ApproveOutcome
    discharge: DischargeOut


class CaseHandOff(Schema):
    """A case record made into a draft care card: the draft, and what to show while checking it
    (the page text it came from, notes and the fields to check)."""

    discharge: DischargeOut
    read: ExtractResponse
