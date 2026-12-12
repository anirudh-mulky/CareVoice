"""The case record: everything the hospital's case sheet and discharge summary say.

One structured record per admission, read page by page from the doctor's phone photos (or a
PDF) and then checked, fixed by voice and approved. Field paths are flat ("patient_name",
"discharge_medicines[1].frequency", "follow_up.date"); the group classes below only say which
section of the record a field sits in.

Rules for every field: copy only what the pages say, never guess; a field that could not be
read goes in unclear_fields; provenance says which page each field came from.

Who sees what: PATIENT_FIELDS may go on the patient's care card; everything else is for
doctors and nurses only and is never read out to the patient.
"""

import datetime as dt
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

from app.ai.tasks.common import TemplateRef

Presence = Literal["present", "absent", "not_recorded"]
Sex = Literal["male", "female", "other"]


class _Part(BaseModel):
    # A half-read page must still validate, and an unknown key from a model is ignored.
    model_config = ConfigDict(extra="ignore")


# ---- shapes used inside the record --------------------------------------------------------


class Carer(_Part):
    name: str | None = None
    relation: str | None = None
    phone: str | None = None


class TreatingDoctor(_Part):
    name: str | None = None
    designation: str | None = None
    qualification: str | None = None
    registration_no: str | None = None
    council: str | None = None


class Consultant(_Part):
    name: str | None = None
    specialty: str | None = None


class Complaint(_Part):
    complaint: str | None = None
    duration_as_written: str | None = None


class PastCondition(_Part):
    condition: str | None = None
    since: str | None = None
    on_treatment: bool | None = None
    # Changes care at home (diabetes, hypertension, on blood thinners): goes on the card.
    changes_care_at_home: bool = True


class PastSurgery(_Part):
    procedure: str | None = None
    year: str | None = None


class PersonalHistory(_Part):
    diet: Literal["veg", "non_veg", "eggetarian"] | None = None
    smoking: str | None = None
    alcohol: str | None = None
    tobacco_chewing: str | None = None
    sleep: str | None = None
    appetite: str | None = None
    bowel_bladder: str | None = None


class Vitals(_Part):
    pulse: int | None = Field(default=None, ge=0, le=300)
    bp_systolic: int | None = Field(default=None, ge=0, le=300)
    bp_diastolic: int | None = Field(default=None, ge=0, le=250)
    resp_rate: int | None = Field(default=None, ge=0, le=100)
    temperature: float | None = None
    temp_unit: Literal["F", "C"] | None = None
    spo2: int | None = Field(default=None, ge=0, le=100)
    spo2_note: str | None = None  # "on room air" / "on O2"
    grbs: int | None = None  # bedside glucose, mg/dL
    weight_kg: float | None = None
    height_cm: float | None = None


class Investigation(_Part):
    kind: Literal["lab", "imaging", "ecg", "other"] = "lab"
    name: str | None = None
    value: str | None = None  # as written: "12.4"
    unit: str | None = None
    reference_range: str | None = None
    flag: Literal["high", "low", "abnormal", "normal", "none"] = "none"
    date: dt.date | None = None
    impression: str | None = None


class Procedure(_Part):
    name: str | None = None
    date: dt.date | None = None
    side: Literal["right", "left", "both"] | None = None
    anaesthesia: str | None = None
    findings: str | None = None


class Medicine(_Part):
    name: str | None = None  # generic name as written, without Tab/Cap/E/D
    brand: str | None = None
    form: (
        Literal["tablet", "capsule", "syrup", "drops", "ointment", "injection", "inhaler", "other"]
        | None
    ) = None
    strength: str | None = None  # "500 mg", "0.5%"
    dose: str | None = None  # "1 tab", "1 drop", "500 mg"
    route_site: str | None = None  # "oral", "right eye"
    frequency: str | None = None  # spelled out: "twice a day"
    frequency_as_written: str | None = None  # "BD", "1-0-1"
    timing: Literal["before_food", "after_food", "with_food", "bedtime", "none"] | None = None
    duration_days: int | Literal["until_review"] | None = None
    taper: str | None = None
    status: Literal["new", "continue", "changed", "stop"] | None = None


class Advice(_Part):
    diet: list[str] = Field(default_factory=list)
    activity: list[str] = Field(default_factory=list)
    wound_or_local_care: list[str] = Field(default_factory=list)
    other: list[str] = Field(default_factory=list)


class FollowUp(_Part):
    date: dt.date | None = None
    place: str | None = None
    doctor: str | None = None
    tests_before: list[str] = Field(default_factory=list)
    as_written: str | None = None


class RedFlag(_Part):
    sign: str | None = None
    action: str | None = None
    source: str | None = None  # "page" or "template"


# ---- the 14 groups (flat: their fields sit at the top of the record) ----------------------


class Episode(_Part):
    """1. Hospital and episode."""

    hospital_name: str | None = None
    branch: str | None = None
    department: str | None = None
    unit: str | None = None
    ward: str | None = None
    bed: str | None = None
    uhid: str | None = None
    ip_number: str | None = None
    admitted_at: dt.datetime | None = None
    discharged_at: dt.datetime | None = None
    mode_of_admission: Literal["emergency", "opd", "referral", "transfer", "other"] | None = None
    referred_by: str | None = None
    discharge_type: Literal["routine", "lama", "referred", "absconded", "death"] = "routine"
    scheme_id: str | None = None
    mlc: bool | None = None


class Identity(_Part):
    """2. Patient identity."""

    patient_name: str | None = None
    age_years: int | None = Field(default=None, ge=0, le=120)
    dob: dt.date | None = None
    sex: Sex | None = None
    guardian_name: str | None = None
    phone: str | None = None
    address: str | None = None
    abha_number: str | None = None
    preferred_language: str | None = None
    carer: Carer = Field(default_factory=Carer)


class TreatingTeam(_Part):
    """3. Treating team."""

    treating_doctor: TreatingDoctor = Field(default_factory=TreatingDoctor)
    consultants: list[Consultant] = Field(default_factory=list)
    surgeon: str | None = None
    anaesthetist: str | None = None
    discharging_doctor: str | None = None


class History(_Part):
    """4. Presenting complaints and history."""

    reason_for_admission: str | None = None
    chief_complaints: list[Complaint] = Field(default_factory=list)
    history_of_present_illness: str | None = None
    past_history: list[PastCondition] = Field(default_factory=list)
    past_surgical_history: list[PastSurgery] = Field(default_factory=list)
    drug_history: list[Medicine] = Field(default_factory=list)
    family_history: str | None = None
    personal_history: PersonalHistory = Field(default_factory=PersonalHistory)
    obstetric_menstrual_history: str | None = None
    # None: not recorded (blocks approval); []: no known allergies (NKDA counts).
    allergies: list[str] | None = None


class GeneralExam(_Part):
    """5. General examination on admission ("P/I/C/C/L/E"; "NAD" or "-" means absent)."""

    consciousness: str | None = None
    built_nourishment: str | None = None
    pallor: Presence = "not_recorded"
    icterus: Presence = "not_recorded"
    cyanosis: Presence = "not_recorded"
    clubbing: Presence = "not_recorded"
    lymphadenopathy: Presence = "not_recorded"
    pedal_edema: Presence = "not_recorded"
    other_findings: str | None = None


class VitalsGroup(_Part):
    """6. Vitals, on admission and at discharge."""

    vitals_admission: Vitals = Field(default_factory=Vitals)
    vitals_discharge: Vitals = Field(default_factory=Vitals)


class SystemicExam(_Part):
    """7. Systemic and local examination, in the page's own words."""

    cvs: str | None = None
    rs: str | None = None
    pa: str | None = None
    cns: str | None = None
    local_examination: str | None = None
    other_systems: str | None = None


class Investigations(_Part):
    """8. Investigations (staff only; never interpreted for the patient)."""

    investigations: list[Investigation] = Field(default_factory=list)


class Diagnosis(_Part):
    """9. Diagnosis and procedures."""

    provisional_diagnosis: str | None = None
    final_diagnosis: str | None = None
    secondary_diagnoses: list[str] = Field(default_factory=list)
    icd10: str | None = None
    procedures: list[Procedure] = Field(default_factory=list)
    template_name: str | None = None  # exactly one of the hospital's templates, or null


class Course(_Part):
    """10. Course in the hospital and condition at discharge."""

    course_in_hospital: str | None = None
    treatment_given: list[str] = Field(default_factory=list)
    complications: list[str] = Field(default_factory=list)
    condition_at_discharge: Literal["stable", "improved", "unchanged", "referred"] | None = None
    condition_at_discharge_text: str | None = None


class Medicines(_Part):
    """11. Discharge medicines (feed the dose reminders and the medicine check)."""

    discharge_medicines: list[Medicine] = Field(default_factory=list)


class AdviceGroup(_Part):
    """12. Advice and follow-up."""

    advice: Advice = Field(default_factory=Advice)
    follow_up: FollowUp = Field(default_factory=FollowUp)


class RedFlags(_Part):
    """13. When to come back."""

    red_flags: list[RedFlag] = Field(default_factory=list)


class Contacts(_Part):
    """14. Contacts and sign-off."""

    hospital_phone: str | None = None
    ward_phone: str | None = None
    emergency_phone: str | None = None
    signed_by: str | None = None
    signed_on: dt.date | None = None


GROUPS: tuple[type[_Part], ...] = (
    Episode,
    Identity,
    TreatingTeam,
    History,
    GeneralExam,
    VitalsGroup,
    SystemicExam,
    Investigations,
    Diagnosis,
    Course,
    Medicines,
    AdviceGroup,
    RedFlags,
    Contacts,
)


class CaseRecord(
    Episode,
    Identity,
    TreatingTeam,
    History,
    GeneralExam,
    VitalsGroup,
    SystemicExam,
    Investigations,
    Diagnosis,
    Course,
    Medicines,
    AdviceGroup,
    RedFlags,
    Contacts,
):
    """The whole record. Every field is optional, so a half-read page still validates."""

    unclear_fields: list[str] = Field(default_factory=list)
    # Field path -> the page number it was read from.
    provenance: dict[str, int] = Field(default_factory=dict)


# Paths whose value may go on the patient's care card and that the assistant may answer from.
# A path covers everything under it ("discharge_medicines" covers each medicine's dose).
PATIENT_FIELDS: frozenset[str] = frozenset(
    {
        "hospital_name",
        "branch",
        "department",
        "unit",
        "admitted_at",
        "discharged_at",
        "patient_name",
        "age_years",
        "sex",
        "preferred_language",
        "carer.name",
        "carer.relation",
        "treating_doctor.name",
        "treating_doctor.designation",
        "treating_doctor.qualification",
        "reason_for_admission",
        "past_history",  # only conditions that change care at home reach the card
        "drug_history",
        "allergies",
        "final_diagnosis",
        "procedures",  # name, date and side reach the card
        "condition_at_discharge",
        "condition_at_discharge_text",
        "discharge_medicines",
        "advice",
        "follow_up",
        "red_flags",
        "hospital_phone",
        "ward_phone",
        "emergency_phone",
    }
)


def is_patient_field(path: str) -> bool:
    """True if this path (or a path above it) may go to the patient."""
    head = path.split("[", 1)[0]
    while head:
        if head in PATIENT_FIELDS:
            return True
        head = head.rpartition(".")[0]
    return False


class PageText(BaseModel):
    n: int
    text: str


class ExtractCaseRecordInput(BaseModel):
    pages: list[PageText]
    templates: list[TemplateRef]


def joined_text(pages: list[PageText]) -> str:
    """All pages in one text, each after a "--- page N ---" marker."""
    return "\n\n".join(f"--- page {p.n} ---\n{p.text.strip()}" for p in pages)


def section_of(field: str) -> str:
    """The group a top-level field belongs to (for the record screen)."""
    for group in GROUPS:
        if field in group.model_fields:
            return group.__name__
    return "Other"


def empty() -> dict[str, Any]:
    return CaseRecord().model_dump(mode="json", exclude={"unclear_fields", "provenance"})
