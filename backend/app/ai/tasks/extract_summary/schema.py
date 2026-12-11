from typing import Literal

from pydantic import BaseModel, Field

from app.ai.tasks.common import TemplateRef


class ExtractSummaryInput(BaseModel):
    summary_text: str  # the printed discharge summary, as text (typed, PDF text layer or OCR)
    templates: list[TemplateRef]


class SummaryMedicine(BaseModel):
    name: str
    dose: str | None = None  # e.g. "500 mg", "1 drop"
    frequency: str | None = None  # e.g. "twice a day", "BD"
    duration_days: int | None = Field(default=None, ge=0, le=365)
    timing: str | None = None  # e.g. "after food", "in the right eye"
    usual: bool = False  # a medicine the patient took before admission and continues


class DischargeSummary(BaseModel):
    """What the signed discharge summary says, field by field. Nothing is inferred."""

    patient_name: str | None = None
    age: int | None = Field(default=None, ge=0, le=120)
    sex: str | None = None
    patient_phone: str | None = None
    diagnosis: str | None = None
    procedure: str | None = None
    template_name: str | None = None  # exactly one of the given template names, or null
    side: Literal["right", "left", "both"] | None = None
    # allergies_recorded: the summary has an allergy line at all ("No known allergies" counts).
    allergies_recorded: bool = False
    allergies: list[str] = Field(default_factory=list)
    conditions: list[str] = Field(default_factory=list)  # e.g. diabetes, on blood thinners
    medicines: list[SummaryMedicine] = Field(default_factory=list)
    instructions: list[str] = Field(default_factory=list)  # diet, activity, wound care
    follow_up: str | None = None  # as written, e.g. "Review in Eye OPD on 18/12/2026"
    unclear_fields: list[str] = Field(default_factory=list)
