"""The CareVoice data model (spec: "Data model").

Every tenant table carries hospital_id so multi-hospital tenancy needs no migration.
All ids are UUIDs, all times are UTC, and events is append-only.

The schema is shared here in core so feature modules never import each other's models.
"""

import enum
import uuid
from datetime import UTC, date, datetime
from typing import Any

from sqlalchemy import (
    JSON,
    Boolean,
    Date,
    DateTime,
    Enum,
    Float,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
    event,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, Mapper, mapped_column

from app.core.db import Base

# jsonb on Postgres, JSON text on SQLite.
JsonType = JSON().with_variant(JSONB(), "postgresql")


def utcnow() -> datetime:
    return datetime.now(UTC)


def _enum(cls: type[enum.Enum]) -> Enum:
    return Enum(cls, native_enum=False, length=32, values_callable=lambda e: [m.value for m in e])


class Role(enum.StrEnum):
    """The permission family. A person's title (consultant, staff nurse ...) is Designation."""

    doctor = "doctor"
    nurse = "nurse"
    admin = "admin"
    coordinator = "coordinator"
    front_desk = "front_desk"


class Designation(enum.StrEnum):
    """What a staff member is called in the hospital, and so what they can see and do
    (core/permissions.py). Role stays the coarse family that older checks use."""

    org_admin = "org_admin"
    group_medical_director = "group_medical_director"
    quality_manager = "quality_manager"
    medical_superintendent = "medical_superintendent"
    nursing_superintendent = "nursing_superintendent"
    care_coordinator = "care_coordinator"
    front_desk = "front_desk"
    hod = "hod"
    consultant = "consultant"
    resident = "resident"
    nurse_in_charge = "nurse_in_charge"
    staff_nurse = "staff_nurse"
    pharmacist = "pharmacist"
    dietitian = "dietitian"
    physiotherapist = "physiotherapist"


class DischargeStatus(enum.StrEnum):
    draft = "draft"
    sent = "sent"
    understood = "understood"
    needs_followup = "needs_followup"
    alert = "alert"
    closed = "closed"


class MessageDirection(enum.StrEnum):
    to_patient = "to_patient"
    to_doctor = "to_doctor"


class MessageKind(enum.StrEnum):
    instructions = "instructions"
    reminder = "reminder"
    teachback_q = "teachback_q"
    teachback_a = "teachback_a"
    report = "report"
    remedy = "remedy"
    doctor_reply = "doctor_reply"
    safety = "safety"  # automatic "visit the hospital today" message on a red flag


class ReportType(enum.StrEnum):
    alert = "alert"
    minor = "minor"
    general = "general"


class ReportStatus(enum.StrEnum):
    new = "new"
    seen = "seen"
    remedy_sent = "remedy_sent"
    replied = "replied"


class JobStatus(enum.StrEnum):
    pending = "pending"
    done = "done"
    failed = "failed"
    cancelled = "cancelled"  # the care episode closed before it was due


class ActorType(enum.StrEnum):
    system = "system"
    doctor = "doctor"
    nurse = "nurse"
    staff = "staff"  # a care coordinator or admin
    patient = "patient"
    carer = "carer"


def _uuid_pk() -> Mapped[uuid.UUID]:
    return mapped_column(primary_key=True, default=uuid.uuid4)


def _hospital_fk() -> Mapped[uuid.UUID]:
    return mapped_column(ForeignKey("hospitals.id", ondelete="CASCADE"), index=True)


def _created_at() -> Mapped[datetime]:
    return mapped_column(DateTime(timezone=True), default=utcnow)


class Hospital(Base):
    __tablename__ = "hospitals"

    id: Mapped[uuid.UUID] = _uuid_pk()
    name: Mapped[str] = mapped_column(String(200))
    city: Mapped[str] = mapped_column(String(100))
    phone: Mapped[str | None] = mapped_column(String(32))  # the patient's "Call hospital" button
    default_languages: Mapped[list[str]] = mapped_column(JsonType, default=list)
    # The hospital group: the legal company that owns the brand and the UHID scheme.
    legal_name: Mapped[str | None] = mapped_column(String(200))
    short_code: Mapped[str | None] = mapped_column(String(8))
    created_at: Mapped[datetime] = _created_at()


class Branch(Base):
    """One medical establishment (one address) of the group, with its own registrations,
    phones and medical superintendent. Dashboards and escalation scope to the branch."""

    __tablename__ = "branches"
    __table_args__ = (UniqueConstraint("hospital_id", "short_code"),)

    id: Mapped[uuid.UUID] = _uuid_pk()
    hospital_id: Mapped[uuid.UUID] = _hospital_fk()
    name: Mapped[str] = mapped_column(String(120))
    short_code: Mapped[str] = mapped_column(String(4))
    address_line: Mapped[str] = mapped_column(String(200))
    locality: Mapped[str] = mapped_column(String(200))
    city: Mapped[str] = mapped_column(String(100))
    district: Mapped[str] = mapped_column(String(100))
    state: Mapped[str] = mapped_column(String(100))
    pin_code: Mapped[str] = mapped_column(String(6))
    phone: Mapped[str] = mapped_column(String(16))
    emergency_phone: Mapped[str] = mapped_column(String(16))  # level 2 escalation fallback
    email: Mapped[str | None] = mapped_column(String(254))
    kpme_reg_no: Mapped[str | None] = mapped_column(String(40))
    kpme_valid_until: Mapped[date | None] = mapped_column(Date)
    hfr_id: Mapped[str | None] = mapped_column(String(16))  # ABDM Health Facility Registry
    nabh_cert_no: Mapped[str | None] = mapped_column(String(20))
    nabh_level: Mapped[str | None] = mapped_column(String(8))  # full | entry | shco
    nabh_valid_from: Mapped[date | None] = mapped_column(Date)
    nabh_valid_until: Mapped[date | None] = mapped_column(Date)
    beds: Mapped[int | None] = mapped_column(Integer)
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = _created_at()


class Department(Base):
    """A specialty at one branch: Ophthalmology at Jayanagar is not Ophthalmology at Whitefield.
    Templates belong to a department; level 1 escalation goes to its doctors."""

    __tablename__ = "departments"
    __table_args__ = (UniqueConstraint("branch_id", "name"),)

    id: Mapped[uuid.UUID] = _uuid_pk()
    hospital_id: Mapped[uuid.UUID] = _hospital_fk()
    branch_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("branches.id", ondelete="CASCADE"), index=True
    )
    name: Mapped[str] = mapped_column(String(60))
    phone: Mapped[str | None] = mapped_column(String(16))
    created_at: Mapped[datetime] = _created_at()


class Ward(Base):
    """Where the patient was admitted. Nurses work by ward; its nurse station phone is the
    level 2 escalation target."""

    __tablename__ = "wards"

    id: Mapped[uuid.UUID] = _uuid_pk()
    hospital_id: Mapped[uuid.UUID] = _hospital_fk()
    branch_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("branches.id", ondelete="CASCADE"), index=True
    )
    department_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("departments.id", ondelete="SET NULL")
    )
    name: Mapped[str] = mapped_column(String(60))
    floor: Mapped[str | None] = mapped_column(String(40))
    phone: Mapped[str] = mapped_column(String(16))
    created_at: Mapped[datetime] = _created_at()


class User(Base):
    """Staff only; patients are not users in Round 2."""

    __tablename__ = "users"
    __table_args__ = (UniqueConstraint("hospital_id", "employee_id"),)

    id: Mapped[uuid.UUID] = _uuid_pk()
    hospital_id: Mapped[uuid.UUID] = _hospital_fk()
    name: Mapped[str] = mapped_column(String(200))
    role: Mapped[Role] = mapped_column(_enum(Role))
    phone: Mapped[str | None] = mapped_column(String(32))
    email: Mapped[str | None] = mapped_column(String(254))
    # scrypt hash ("scrypt$salt$hash"); None means the account can't sign in with a password.
    password_hash: Mapped[str | None] = mapped_column(String(255))
    # The hospital hierarchy. All nullable: rows from before it still work (as a hospital-wide
    # consultant or staff nurse, see core/permissions.py).
    title: Mapped[str | None] = mapped_column(String(8))  # Dr. / Sr. / Mr. / Ms. / Mrs.
    designation: Mapped[Designation | None] = mapped_column(_enum(Designation))
    employee_id: Mapped[str | None] = mapped_column(String(16))
    primary_branch_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("branches.id"))
    qualifications: Mapped[str | None] = mapped_column(String(200))
    specialty: Mapped[str | None] = mapped_column(String(100))
    council: Mapped[str | None] = mapped_column(String(100))  # medical or nursing council
    registration_no: Mapped[str | None] = mapped_column(String(20))  # stored exactly as typed
    registration_year: Mapped[int | None] = mapped_column(Integer)
    hpr_id: Mapped[str | None] = mapped_column(String(14))  # ABDM professional registry
    nmc_uid: Mapped[str | None] = mapped_column(String(32))  # reserved: NMC draft, not in force
    # A person checked the number on the council's register; code never "verifies" it.
    registration_verified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    registration_verified_by_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", use_alter=True)
    )
    active: Mapped[bool | None] = mapped_column(Boolean, default=True)  # None on old rows: active
    created_at: Mapped[datetime] = _created_at()


class StaffAssignment(Base):
    """Where someone works. A consultant may hold sessions at two branches and a resident
    rotates, so one person can have several; one is primary."""

    __tablename__ = "staff_assignments"

    id: Mapped[uuid.UUID] = _uuid_pk()
    hospital_id: Mapped[uuid.UUID] = _hospital_fk()
    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    branch_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("branches.id", ondelete="CASCADE"))
    department_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("departments.id", ondelete="SET NULL")
    )
    ward_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("wards.id", ondelete="SET NULL"))
    designation: Mapped[Designation] = mapped_column(_enum(Designation))
    is_primary: Mapped[bool] = mapped_column(Boolean, default=False)
    reports_to_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"))
    note: Mapped[str | None] = mapped_column(String(100))  # e.g. "Thursday session"
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = _created_at()


class StaffInvite(Base):
    """Staff never sign themselves up: an admin invites them after checking their registration.
    The link holds a random token; only its SHA-256 is stored. Valid 72 hours, used once."""

    __tablename__ = "staff_invites"

    id: Mapped[uuid.UUID] = _uuid_pk()
    hospital_id: Mapped[uuid.UUID] = _hospital_fk()
    name: Mapped[str] = mapped_column(String(100))
    title: Mapped[str] = mapped_column(String(8))
    email: Mapped[str] = mapped_column(String(254))
    phone: Mapped[str] = mapped_column(String(16))
    employee_id: Mapped[str | None] = mapped_column(String(16))
    designation: Mapped[Designation] = mapped_column(_enum(Designation))
    branch_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("branches.id", ondelete="CASCADE"))
    department_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("departments.id", ondelete="SET NULL")
    )
    ward_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("wards.id", ondelete="SET NULL"))
    reports_to_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"))
    qualifications: Mapped[str | None] = mapped_column(String(200))
    specialty: Mapped[str | None] = mapped_column(String(100))
    council: Mapped[str | None] = mapped_column(String(100))
    registration_no: Mapped[str | None] = mapped_column(String(20))
    registration_year: Mapped[int | None] = mapped_column(Integer)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    # Kept only on the demo deploy so the admin page can show the link again.
    demo_token: Mapped[str | None] = mapped_column(String(64))
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    accepted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    accepted_user_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"))
    invited_by_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = _created_at()


class StaffSession(Base):
    """A signed-in staff browser. The cookie holds a random token; only its SHA-256 is stored."""

    __tablename__ = "staff_sessions"

    id: Mapped[uuid.UUID] = _uuid_pk()
    hospital_id: Mapped[uuid.UUID] = _hospital_fk()
    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = _created_at()


class Patient(Base):
    __tablename__ = "patients"
    __table_args__ = (UniqueConstraint("hospital_id", "uhid"),)

    id: Mapped[uuid.UUID] = _uuid_pk()
    hospital_id: Mapped[uuid.UUID] = _hospital_fk()
    name: Mapped[str] = mapped_column(String(200))
    age: Mapped[int | None] = mapped_column(Integer)  # None until the doctor says it
    sex: Mapped[str] = mapped_column(String(16))
    phone: Mapped[str | None] = mapped_column(String(32))
    preferred_language: Mapped[str] = mapped_column(String(8))
    consent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    consent_version: Mapped[str | None] = mapped_column(String(32))
    consent_by: Mapped[str | None] = mapped_column(String(16))  # patient | carer
    consent_method: Mapped[str | None] = mapped_column(String(16))  # spoken | ticked
    # One UHID for the whole group: a patient seen at two branches keeps one record.
    uhid: Mapped[str | None] = mapped_column(String(16))
    dob: Mapped[date | None] = mapped_column(Date)
    alt_phone: Mapped[str | None] = mapped_column(String(32))
    locality: Mapped[str | None] = mapped_column(String(100))
    city: Mapped[str | None] = mapped_column(String(100))
    pin_code: Mapped[str | None] = mapped_column(String(6))
    abha_number: Mapped[str | None] = mapped_column(String(14))  # shown masked; never Aadhaar
    abha_address: Mapped[str | None] = mapped_column(String(100))
    home_branch_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("branches.id"))
    created_at: Mapped[datetime] = _created_at()


class Carer(Base):
    """Receives everything the patient receives."""

    __tablename__ = "carers"

    id: Mapped[uuid.UUID] = _uuid_pk()
    hospital_id: Mapped[uuid.UUID] = _hospital_fk()
    patient_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("patients.id", ondelete="CASCADE"), index=True
    )
    name: Mapped[str] = mapped_column(String(200))
    relation: Mapped[str] = mapped_column(String(50))
    phone: Mapped[str | None] = mapped_column(String(32))
    preferred_language: Mapped[str] = mapped_column(String(8))
    is_primary: Mapped[bool | None] = mapped_column(Boolean)
    created_at: Mapped[datetime] = _created_at()


class Template(Base):
    """Versioned: (id, version) is the key, and a discharge pins the version it used."""

    __tablename__ = "templates"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    version: Mapped[int] = mapped_column(Integer, primary_key=True, default=1)
    hospital_id: Mapped[uuid.UUID] = _hospital_fk()
    doctor_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"))
    name: Mapped[str] = mapped_column(String(200))
    condition: Mapped[str] = mapped_column(String(200))
    # [{name, dose, frequency, duration_days}]
    medicines: Mapped[list[dict[str, Any]]] = mapped_column(JsonType, default=list)
    dos: Mapped[list[str]] = mapped_column(JsonType, default=list)
    donts: Mapped[list[str]] = mapped_column(JsonType, default=list)
    # [{id, label_en, keywords: {lang: [...]}}]
    red_flags: Mapped[list[dict[str, Any]]] = mapped_column(JsonType, default=list)
    # [{id, symptom_en, remedy_en, keywords: {lang: [...]}}]
    minor_symptoms: Mapped[list[dict[str, Any]]] = mapped_column(JsonType, default=list)
    # [{day, time, message_en}]
    reminders: Mapped[list[dict[str, Any]]] = mapped_column(JsonType, default=list)
    follow_up_day: Mapped[int | None] = mapped_column(Integer)
    # The department that owns it (its HOD). Other branches use it by department name.
    department_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("departments.id", ondelete="SET NULL")
    )
    created_at: Mapped[datetime] = _created_at()


class TemplateTranslation(Base):
    """Translated once per template version and language; verified by a doctor or native speaker."""

    __tablename__ = "template_translations"
    __table_args__ = (
        ForeignKeyConstraint(
            ["template_id", "version"],
            ["templates.id", "templates.version"],
            ondelete="CASCADE",
        ),
    )

    template_id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    version: Mapped[int] = mapped_column(Integer, primary_key=True)
    language: Mapped[str] = mapped_column(String(8), primary_key=True)
    hospital_id: Mapped[uuid.UUID] = _hospital_fk()
    content: Mapped[dict[str, Any]] = mapped_column(JsonType, default=dict)
    verified_by: Mapped[str | None] = mapped_column(String(200))
    verified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class Discharge(Base):
    """One per episode of care."""

    __tablename__ = "discharges"
    __table_args__ = (
        ForeignKeyConstraint(
            ["template_id", "template_version"],
            ["templates.id", "templates.version"],
        ),
        Index("ix_discharges_hospital_status", "hospital_id", "status"),
        UniqueConstraint("branch_id", "ip_number"),
    )

    id: Mapped[uuid.UUID] = _uuid_pk()
    hospital_id: Mapped[uuid.UUID] = _hospital_fk()
    patient_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("patients.id", ondelete="CASCADE"), index=True
    )
    doctor_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    template_id: Mapped[uuid.UUID] = mapped_column()
    template_version: Mapped[int] = mapped_column(Integer)
    side: Mapped[str | None] = mapped_column(String(16))  # right / left / both (e.g. which eye)
    extra_instructions: Mapped[list[str]] = mapped_column(JsonType, default=list)
    # Medicines the doctor added at discharge, on top of the template's: name, dose, frequency,
    # duration_days. They join the card's medicine list and the dose reminders.
    extra_medicines: Mapped[list[dict[str, Any]] | None] = mapped_column(JsonType, default=list)
    # Medicine names the doctor confirmed although they are not on the hospital's list.
    checked_medicines: Mapped[list[str] | None] = mapped_column(JsonType, default=list)
    # From the signed discharge summary (the single source of truth) when it was snapped.
    # "summary" or "dictation"; None on rows older than this column means dictation.
    source: Mapped[str | None] = mapped_column(String(16))
    diagnosis: Mapped[str | None] = mapped_column(String(500))
    # None: allergies never recorded; []: no known allergies.
    allergies: Mapped[list[str] | None] = mapped_column(JsonType)
    conditions: Mapped[list[str] | None] = mapped_column(JsonType, default=list)
    # A template line names something the patient is allergic to, and staff checked it is safe.
    allergy_checked: Mapped[bool | None] = mapped_column(Boolean)
    # The summary's text as read, kept for staff (never shown to the patient).
    summary_text: Mapped[str | None] = mapped_column(Text)
    discharged_on: Mapped[date] = mapped_column(Date)
    status: Mapped[DischargeStatus] = mapped_column(
        _enum(DischargeStatus), default=DischargeStatus.draft
    )
    approved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # The admission this episode follows: where, which bed, and who wrote the discharge.
    # doctor_id stays the treating consultant; prepared_by_id may be a nurse or resident.
    branch_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("branches.id"), index=True)
    department_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("departments.id"))
    ward_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("wards.id"))
    ip_number: Mapped[str | None] = mapped_column(String(20))
    admitted_on: Mapped[date | None] = mapped_column(Date)
    bed: Mapped[str | None] = mapped_column(String(10))
    prepared_by_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"))
    # The case record (phone photos of the case sheet) this card was built from, if any.
    case_record_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("case_records.id"))
    # The doctor removed the patient once their care days were over. Nothing is deleted:
    # the row and its history stay for the hospital, but the patient side no longer shows it
    # and the dashboard lists it no more.
    removed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    removed_by_id: Mapped[uuid.UUID | None] = mapped_column()
    created_at: Mapped[datetime] = _created_at()


class Message(Base):
    """The WhatsApp-style chat between patient and care team."""

    __tablename__ = "messages"
    __table_args__ = (Index("ix_messages_discharge_created", "discharge_id", "created_at"),)

    id: Mapped[uuid.UUID] = _uuid_pk()
    hospital_id: Mapped[uuid.UUID] = _hospital_fk()
    discharge_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("discharges.id", ondelete="CASCADE"))
    direction: Mapped[MessageDirection] = mapped_column(_enum(MessageDirection))
    kind: Mapped[MessageKind] = mapped_column(_enum(MessageKind))
    text_native: Mapped[str | None] = mapped_column(Text)
    text_en: Mapped[str | None] = mapped_column(Text)
    language: Mapped[str] = mapped_column(String(8))
    audio_url: Mapped[str | None] = mapped_column(String(500))
    played_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = _created_at()


class Report(Base):
    """The doctor's English report built from a patient's spoken symptom."""

    __tablename__ = "reports"
    __table_args__ = (Index("ix_reports_status_created", "status", "created_at"),)

    id: Mapped[uuid.UUID] = _uuid_pk()
    hospital_id: Mapped[uuid.UUID] = _hospital_fk()
    discharge_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("discharges.id", ondelete="CASCADE"), index=True
    )
    audio_url: Mapped[str | None] = mapped_column(String(500))
    transcript_native: Mapped[str] = mapped_column(Text)
    detected_language: Mapped[str] = mapped_column(String(8))
    stt_confidence: Mapped[float | None] = mapped_column(Float)
    translation_en: Mapped[str | None] = mapped_column(Text)
    report_json: Mapped[dict[str, Any]] = mapped_column(JsonType, default=dict)
    matched_flag_ids: Mapped[list[str]] = mapped_column(JsonType, default=list)
    matched_minor_ids: Mapped[list[str]] = mapped_column(JsonType, default=list)
    # [{minor_id, remedy_en}] — always copied from the template, never LLM text
    suggested_remedies: Mapped[list[dict[str, Any]]] = mapped_column(JsonType, default=list)
    type: Mapped[ReportType] = mapped_column(_enum(ReportType))
    status: Mapped[ReportStatus] = mapped_column(_enum(ReportStatus), default=ReportStatus.new)
    reported_by: Mapped[ActorType] = mapped_column(_enum(ActorType), default=ActorType.patient)
    confirmed_by_patient: Mapped[bool] = mapped_column(Boolean, default=False)
    # The patient said "no" to the read-back: kept for the audit, never shown to the doctor.
    rejected_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = _created_at()


class PatientPost(Base):
    """Something a doctor put on a patient's profile: a note, a file (lab report, scan) or both.

    It belongs to the patient, so it stays with them across hospital stays. discharge_id is the
    stay it was posted from, which also decides which staff may see it."""

    __tablename__ = "patient_posts"
    __table_args__ = (Index("ix_patient_posts_patient_created", "patient_id", "created_at"),)

    id: Mapped[uuid.UUID] = _uuid_pk()
    hospital_id: Mapped[uuid.UUID] = _hospital_fk()
    patient_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("patients.id", ondelete="CASCADE"))
    discharge_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("discharges.id", ondelete="CASCADE"))
    author_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    text_en: Mapped[str | None] = mapped_column(Text)
    text_native: Mapped[str | None] = mapped_column(Text)  # None: not translated
    language: Mapped[str] = mapped_column(String(8))  # of text_native
    file_name: Mapped[str | None] = mapped_column(String(200))
    content_type: Mapped[str | None] = mapped_column(String(40))
    size_bytes: Mapped[int | None] = mapped_column(Integer)
    storage_key: Mapped[str | None] = mapped_column(String(200))
    # "summary": one photographed page of the discharge summary (page_no from 1). It shows
    # under its stay, not as a message, and only once the discharge is approved.
    kind: Mapped[str | None] = mapped_column(String(16))
    page_no: Mapped[int | None] = mapped_column(Integer)
    # Posted by mistake: hidden from everyone and its file deleted.
    withdrawn_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = _created_at()


class Event(Base):
    """Append-only audit timeline. Rows are never updated or deleted."""

    __tablename__ = "events"
    __table_args__ = (Index("ix_events_discharge_created", "discharge_id", "created_at"),)

    id: Mapped[uuid.UUID] = _uuid_pk()
    hospital_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("hospitals.id", ondelete="CASCADE"), index=True
    )
    discharge_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("discharges.id", ondelete="CASCADE")
    )
    actor_type: Mapped[ActorType] = mapped_column(_enum(ActorType), default=ActorType.system)
    actor_id: Mapped[uuid.UUID | None] = mapped_column()
    type: Mapped[str] = mapped_column(String(64), index=True)
    payload: Mapped[dict[str, Any]] = mapped_column(JsonType, default=dict)
    created_at: Mapped[datetime] = _created_at()


class ScheduledJob(Base):
    """Reminders and retries."""

    __tablename__ = "scheduled_jobs"
    __table_args__ = (Index("ix_scheduled_jobs_status_due", "status", "due_at"),)

    id: Mapped[uuid.UUID] = _uuid_pk()
    hospital_id: Mapped[uuid.UUID] = _hospital_fk()
    discharge_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("discharges.id", ondelete="CASCADE"))
    kind: Mapped[str] = mapped_column(String(32))
    payload: Mapped[dict[str, Any]] = mapped_column(JsonType, default=dict)
    due_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    status: Mapped[JobStatus] = mapped_column(_enum(JobStatus), default=JobStatus.pending)
    attempts: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = _created_at()


class AccessToken(Base):
    """Patient and carer links: no login, an unguessable token in the URL (spec: "API design").

    Only a SHA-256 hash is stored, so a database leak does not leak working links.
    Tokens expire after the care episode and can be revoked.
    """

    __tablename__ = "access_tokens"

    id: Mapped[uuid.UUID] = _uuid_pk()
    hospital_id: Mapped[uuid.UUID] = _hospital_fk()
    discharge_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("discharges.id", ondelete="CASCADE"), index=True
    )
    recipient_type: Mapped[ActorType] = mapped_column(_enum(ActorType))  # patient or carer
    recipient_id: Mapped[uuid.UUID] = mapped_column()
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = _created_at()


class PushSubscription(Base):
    """A phone that turned on reminders (web push) from a patient or carer link.

    Tied to the link it was made from: a revoked or expired link (care closed, new links
    sent) is never used to push again. The browser's push keys are not secrets of ours.
    """

    __tablename__ = "push_subscriptions"

    id: Mapped[uuid.UUID] = _uuid_pk()
    hospital_id: Mapped[uuid.UUID] = _hospital_fk()
    discharge_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("discharges.id", ondelete="CASCADE"), index=True
    )
    token_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("access_tokens.id", ondelete="CASCADE"), index=True
    )
    recipient_type: Mapped[ActorType] = mapped_column(_enum(ActorType))
    recipient_id: Mapped[uuid.UUID] = mapped_column()
    endpoint: Mapped[str] = mapped_column(String(1000), unique=True)
    p256dh: Mapped[str] = mapped_column(String(200))
    auth: Mapped[str] = mapped_column(String(100))
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = _created_at()


class StaffPushSubscription(Base):
    """A doctor's phone or browser that turned on alert notifications (web push).

    Used only to say that an alert is waiting; signing out retires it.
    """

    __tablename__ = "staff_push_subscriptions"

    id: Mapped[uuid.UUID] = _uuid_pk()
    hospital_id: Mapped[uuid.UUID] = _hospital_fk()
    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    endpoint: Mapped[str] = mapped_column(String(1000), unique=True)
    p256dh: Mapped[str] = mapped_column(String(200))
    auth: Mapped[str] = mapped_column(String(100))
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = _created_at()


class UploadStatus(enum.StrEnum):
    collecting = "collecting"  # pages being added from the phone
    reading = "reading"  # pages being read in the background
    ready = "ready"  # the case record is drafted
    failed = "failed"  # no page could be read
    approved = "approved"  # its record became an approved discharge
    discarded = "discarded"  # cancelled; its files are deleted at once


class PageStatus(enum.StrEnum):
    stored = "stored"
    read = "read"
    failed = "failed"


class CaseRecordStatus(enum.StrEnum):
    draft = "draft"
    approved = "approved"


class CaseUpload(Base):
    """One set of phone photos (or PDFs) of a patient's case sheet and discharge summary.

    The phone adds pages, the laptop watches the same row: no file passes between them."""

    __tablename__ = "case_uploads"

    id: Mapped[uuid.UUID] = _uuid_pk()
    hospital_id: Mapped[uuid.UUID] = _hospital_fk()
    created_by: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    status: Mapped[UploadStatus] = mapped_column(
        _enum(UploadStatus), default=UploadStatus.collecting
    )
    error: Mapped[str | None] = mapped_column(String(500))
    record_id: Mapped[uuid.UUID | None] = mapped_column()
    created_at: Mapped[datetime] = _created_at()
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow
    )


class CasePage(Base):
    """One page of an upload. The file lives in the document store under storage_key, a path
    with no names in it; text is what was read from it (staff only)."""

    __tablename__ = "case_pages"
    __table_args__ = (Index("ix_case_pages_upload_n", "upload_id", "n"),)

    id: Mapped[uuid.UUID] = _uuid_pk()
    hospital_id: Mapped[uuid.UUID] = _hospital_fk()
    upload_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("case_uploads.id", ondelete="CASCADE"), index=True
    )
    n: Mapped[int] = mapped_column(Integer)  # order, from 1
    kind: Mapped[str] = mapped_column(String(8))  # image / pdf
    content_type: Mapped[str] = mapped_column(String(40))
    size_bytes: Mapped[int] = mapped_column(Integer)
    storage_key: Mapped[str | None] = mapped_column(String(200))  # None once deleted
    status: Mapped[PageStatus] = mapped_column(_enum(PageStatus), default=PageStatus.stored)
    text: Mapped[str | None] = mapped_column(Text)
    error: Mapped[str | None] = mapped_column(String(500))
    created_at: Mapped[datetime] = _created_at()


class CaseRecordRow(Base):
    """The structured case record read from an upload's pages (see ai/tasks/extract_case_record).

    data is the record as JSON; provenance says which page (or dictation) each field came from;
    unclear_fields are the paths a person must check before approval."""

    __tablename__ = "case_records"

    id: Mapped[uuid.UUID] = _uuid_pk()
    hospital_id: Mapped[uuid.UUID] = _hospital_fk()
    upload_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("case_uploads.id", ondelete="CASCADE"), index=True
    )
    discharge_id: Mapped[uuid.UUID | None] = mapped_column()
    data: Mapped[dict[str, Any]] = mapped_column(JsonType, default=dict)
    provenance: Mapped[dict[str, Any]] = mapped_column(JsonType, default=dict)
    unclear_fields: Mapped[list[str]] = mapped_column(JsonType, default=list)
    status: Mapped[CaseRecordStatus] = mapped_column(
        _enum(CaseRecordStatus), default=CaseRecordStatus.draft
    )
    approved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    photos_deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = _created_at()
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow
    )


class AppendOnlyError(RuntimeError):
    pass


@event.listens_for(Event, "before_update")
def _block_event_update(_mapper: Mapper[Event], _conn: Any, _target: Event) -> None:
    raise AppendOnlyError("events is append-only: rows cannot be updated")


@event.listens_for(Event, "before_delete")
def _block_event_delete(_mapper: Mapper[Event], _conn: Any, _target: Event) -> None:
    raise AppendOnlyError("events is append-only: rows cannot be deleted")
