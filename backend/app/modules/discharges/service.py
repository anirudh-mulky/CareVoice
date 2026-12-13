"""Dictated discharge: extract a card, save it as a draft, and approve it.

Approval is the safety gate: the server recomputes unclear fields on every save and on
approve, and refuses while any remain. Approve is idempotent: a double tap returns the
first result and publishes discharge.approved exactly once.
"""

import re
import uuid
from datetime import UTC, date, datetime
from pathlib import Path
from typing import Any, cast

from sqlalchemy import CursorResult, func, select, update
from sqlalchemy.orm import Session

from app.ai.document import DocumentText, pages_text, summary_text
from app.ai.registry import Source, run_task
from app.ai.tasks.common import TemplateRef
from app.ai.tasks.extract_discharge.schema import ExtractDischargeInput
from app.ai.tasks.extract_summary.check import unfound
from app.ai.tasks.extract_summary.schema import (
    DischargeSummary,
    ExtractSummaryInput,
    SummaryMedicine,
)
from app.core import permissions
from app.core.contacts import contacts_for
from app.core.context import Staff, display_name
from app.core.errors import AppError, not_found
from app.core.events import (
    ALERT_ESCALATED,
    DISCHARGE_APPROVED,
    DRAFT_DISCARDED,
    REPORT_ALERT,
    DomainEvent,
    EventBus,
)
from app.core.models import (
    ActorType,
    Branch,
    Carer,
    Discharge,
    DischargeStatus,
    Event,
    Message,
    MessageKind,
    Patient,
    Report,
    ReportStatus,
    ReportType,
    Role,
    Template,
    TemplateTranslation,
    User,
    Ward,
)
from app.modules.discharges import placement
from app.modules.discharges.schemas import (
    ApproveIn,
    ApproveResult,
    DischargeCard,
    DischargeListItem,
    DischargeOut,
    ExtractResponse,
    FieldHint,
    PatientRef,
    TemplateOption,
)
from app.providers.registry import ProviderRegistry
from app.rules.allergies import conflicts as allergy_conflicts
from app.rules.extractors import extract_discharge as rule_extract
from app.rules.extractors import find_phone, is_phone_fragment, medicine_issue, mentions_medicine
from app.rules.lexicon import get_lexicon
from app.rules.medicines import (
    AS_NEEDED,
    check_name,
    misheard_word,
    parse,
    times_for,
    to_second_person,
)
from app.rules.text import normalise

REQUIRED = ("patient_name", "age", "template_name", "language")
# A synthetic printed summary (no real patient) for the demo: print it, photograph it.
SAMPLE_SUMMARY = Path(__file__).parents[2] / "seed" / "sample_summary.txt"
PHONE = re.compile(r"^\+91[6-9]\d{9}$")
# Dashboard order: alerts first, then patients who need follow-up.
STATUS_ORDER = {
    DischargeStatus.alert: 0,
    DischargeStatus.needs_followup: 1,
    DischargeStatus.sent: 2,
    DischargeStatus.understood: 3,
    DischargeStatus.draft: 4,
    DischargeStatus.closed: 5,
}


def today() -> date:
    return datetime.now(UTC).date()


def recovery_day(discharged_on: date) -> int:
    """Day 1 is the day of discharge."""
    return max(1, (today() - discharged_on).days + 1)


# --- Templates available to this doctor ----------------------------------------


def template_options(session: Session, hospital_id: uuid.UUID) -> list[TemplateOption]:
    latest = (
        select(Template.id, func.max(Template.version).label("version"))
        .where(Template.hospital_id == hospital_id)
        .group_by(Template.id)
        .subquery()
    )
    rows = session.scalars(
        select(Template).join(
            latest, (Template.id == latest.c.id) & (Template.version == latest.c.version)
        )
    )
    unchecked: dict[tuple[uuid.UUID, int], list[str]] = {}
    for tid, version, lang in session.execute(
        select(
            TemplateTranslation.template_id,
            TemplateTranslation.version,
            TemplateTranslation.language,
        ).where(
            TemplateTranslation.hospital_id == hospital_id,
            TemplateTranslation.verified_by.is_(None),
        )
    ):
        unchecked.setdefault((tid, version), []).append(lang)
    return [
        TemplateOption(
            id=t.id,
            version=t.version,
            name=t.name,
            condition=t.condition,
            unchecked_languages=sorted(unchecked.get((t.id, t.version), [])),
        )
        for t in rows
    ]


def _resolve_template(card: DischargeCard, options: list[TemplateOption]) -> TemplateOption | None:
    """Fill template_id from the name or the name from the id; None if neither matches."""
    match = None
    if card.template_id is not None:
        match = next((o for o in options if o.id == card.template_id), None)
    elif card.template_name:
        wanted = normalise(card.template_name)
        match = next((o for o in options if normalise(o.name) == wanted), None)
    card.template_id = match.id if match else None
    card.template_name = match.name if match else card.template_name
    return match


# --- Validation: the approval gate ------------------------------------------------


def unclear_fields(card: DischargeCard, options: list[TemplateOption]) -> list[str]:
    """Everything the doctor must fix before this card can reach a patient."""
    return review(card, options)[0]


def medicine_hint(extra: str, checked: list[str]) -> FieldHint | None:
    """Why a dictated medicine line is not ready, or None when it is."""
    med = parse(extra)
    if med is None:
        return None
    name, frequency = str(med["name"]), str(med["frequency"])
    if not frequency:
        return FieldHint(message="Say or type how often, for example twice a day.")
    if times_for(frequency) is None and not AS_NEEDED.search(normalise(frequency)):
        return FieldHint(
            message=f'The app cannot remind "{frequency}". Say twice a day, at night or weekly.'
        )
    known, suggestion = check_name(name)
    if known or normalise(name) in {normalise(c) for c in checked}:
        return None
    ask = f"Did you mean {suggestion}? " if suggestion else "Check the spelling. "
    word = misheard_word(extra)
    return FieldHint(
        misheard=word[0] if word and suggestion else None,
        message=f'"{name}" is not a medicine we know. {ask}Fix the name, or confirm it.',
        suggestion=suggestion,
        medicine_name=name,
        can_confirm=True,
    )


ALLERGY_LINE = "You are allergic to"


def allergy_line(allergies: list[str]) -> str:
    return (
        f"{ALLERGY_LINE}: {', '.join(allergies)}. Tell every doctor and chemist before you "
        "take any new medicine"
    )


def _template_lines(template: Template | None) -> list[str]:
    """What the template itself will tell the patient to take or do."""
    if template is None:
        return []
    lines = [str(m.get("name", "")) for m in template.medicines]
    lines += [str(m.get("remedy_en", "")) for m in template.minor_symptoms]
    return [line for line in lines if line]


def allergy_review(card: DischargeCard, template: Template | None) -> FieldHint | None:
    """Why the allergies block approval, or None when they do not."""
    if card.allergies is None:
        if card.source != "summary":
            return None  # dictation does not ask for allergies (yet)
        return FieldHint(
            message="The summary has no allergy line. Ask the patient, then type their "
            'allergies, or tick "No known allergies".'
        )
    lines = [e for e in card.extra_instructions if not e.startswith(ALLERGY_LINE)]
    found = allergy_conflicts(card.allergies, [*_template_lines(template), *lines])
    if not found or card.allergy_checked:
        return None
    named = "; ".join(f'"{line}" ({allergy})' for allergy, line in found[:3])
    return FieldHint(
        message=f"The patient is allergic, and this card names it: {named}. Check with the "
        "doctor, change the line, or confirm it is safe.",
        can_confirm=True,
    )


def review(
    card: DischargeCard, options: list[TemplateOption], template: Template | None = None
) -> tuple[list[str], dict[str, FieldHint]]:
    """Unclear fields and, for dictated medicines and allergies, why."""
    out: list[str] = []
    hints: dict[str, FieldHint] = {}
    if not (card.patient_name or "").strip():
        out.append("patient_name")
    if card.age is None:
        out.append("age")
    if _resolve_template(card, options) is None:
        out.append("template_name")
    if card.language not in get_lexicon().languages:
        out.append("language")
    if card.carer_phone and not PHONE.match(card.carer_phone.replace(" ", "")):
        out.append("carer_phone")
    if card.patient_phone and not PHONE.match(card.patient_phone.replace(" ", "")):
        out.append("patient_phone")
    lex = get_lexicon()
    for i, extra in enumerate(card.extra_instructions):
        field = f"extra_instructions[{i}]"
        if not extra.strip() or medicine_issue(normalise(extra), lex):
            out.append(field)
        elif hint := medicine_hint(extra, card.checked_medicines):
            out.append(field)
            hints[field] = hint
    if allergy := allergy_review(card, template):
        out.append("allergies")
        hints["allergies"] = allergy
    return out, hints


_WORD = re.compile(r"[a-z0-9.%]+")
_STOP = {"a", "an", "the", "and", "so", "to", "for", "of", "add", "also", "please", "with"}


def _words(text: str) -> set[str]:
    return {w for w in _WORD.findall(text.lower()) if w not in _STOP}


def missing_extras(found: list[str], from_rules: list[str]) -> list[str]:
    """Rule-engine medicines that none of `found` covers (most of their words absent).

    The net exists so a dosed medicine is never lost. Other rule pieces ("He is diabetic",
    "Use the standard") are fragments of what the LLM already rewrote whole, so they stay out.
    """
    out: list[str] = []
    for extra in from_rules:
        words = _words(extra)
        if len(words) < 2 or not mentions_medicine(extra):
            continue
        covered = any(len(words & _words(f)) / len(words) >= 0.5 for f in [*found, *out])
        if not covered:
            out.append(extra)
    return out


CARD_FIELDS = {
    "patient_name",
    "age",
    "template_name",
    "side",
    "language",
    "carer_phone",
    "patient_phone",
    "allergies",
}


def _field_name(flag: str, card: DischargeCard) -> str | None:
    """An extractor's unclear flag as a card field name; an LLM sometimes quotes the text."""
    flag = flag.strip()
    if flag in CARD_FIELDS:
        return flag
    match = re.fullmatch(r"extra_instructions\[(\d+)\]", flag)
    if match and int(match.group(1)) < len(card.extra_instructions):
        return flag
    for i, extra in enumerate(card.extra_instructions):
        if flag and flag.lower() == extra.lower():
            return f"extra_instructions[{i}]"
    return None


def _clean(card: DischargeCard) -> DischargeCard:
    card.patient_name = (card.patient_name or "").strip() or None
    card.extra_instructions = [
        e[:1].upper() + e[1:] for e in (x.strip() for x in card.extra_instructions) if e
    ]
    if card.carer_phone:
        digits = re.sub(r"\D", "", card.carer_phone)
        card.carer_phone = f"+91{digits[-10:]}" if len(digits) >= 10 else card.carer_phone.strip()
    if card.patient_phone:
        digits = re.sub(r"\D", "", card.patient_phone)
        card.patient_phone = (
            f"+91{digits[-10:]}" if len(digits) >= 10 else card.patient_phone.strip()
        )
    return card


# --- Patients -----------------------------------------------------------------------


def _find_patient(
    session: Session, hospital_id: uuid.UUID, name: str, age: int | None = None
) -> Patient | None:
    """The same patient as before: same name and, when an age is given, the same age (a year
    either way, for a birthday). Two different people with one name are never merged.

    A doctor often dictates only the first name ("Ramesh, 68"): that finds "Ramesh Gowda" only
    when exactly one patient of that age has that first name."""
    spoken = name.strip().lower()

    def same_age(p: Patient) -> bool:
        return age is None or p.age is None or abs(p.age - age) <= 1

    candidates = session.scalars(
        select(Patient)
        .where(Patient.hospital_id == hospital_id, func.lower(Patient.name) == spoken)
        .order_by(Patient.created_at.desc())
    )
    for patient in candidates:
        if same_age(patient):
            return patient
    if not spoken or " " in spoken or age is None:
        return None
    first = [
        p
        for p in session.scalars(
            select(Patient).where(
                Patient.hospital_id == hospital_id, func.lower(Patient.name).like(f"{spoken} %")
            )
        )
        if same_age(p)
    ]
    return first[0] if len(first) == 1 else None


def _patient_ref(p: Patient) -> PatientRef:
    return PatientRef(
        id=p.id,
        name=p.name,
        age=p.age,
        preferred_language=p.preferred_language,
        consented=p.consent_at is not None,
    )


def _check_phones(card: DischargeCard, options: list[TemplateOption]) -> None:
    """A phone number that is not a valid Indian mobile is never saved silently."""
    bad = [
        f
        for f, value in (("patient_phone", card.patient_phone), ("carer_phone", card.carer_phone))
        if value and not PHONE.match(value.replace(" ", ""))
    ]
    if bad:
        raise AppError(
            422,
            "unclear_fields",
            "Check the phone number: 10 digits, starting with 6, 7, 8 or 9.",
            {"unclear_fields": sorted(set(unclear_fields(card, options)) | set(bad))},
        )


def _upsert_patient(session: Session, staff: Staff, card: DischargeCard) -> Patient:
    """The UHID finds the patient first (one number for life, at every branch); otherwise the
    name and age; otherwise a new patient with a new UHID."""
    assert card.patient_name
    uhid = placement.check_uhid(card.uhid) if card.uhid else None
    patient = placement.find_by_uhid(session, staff.hospital_id, uhid) if uhid else None
    if patient is None:
        patient = _find_patient(session, staff.hospital_id, card.patient_name, card.age)
        if patient is not None and uhid and patient.uhid and patient.uhid != uhid:
            patient = None  # same name, different UHID: a different person
    if patient is None:
        patient = Patient(
            hospital_id=staff.hospital_id,
            name=card.patient_name,
            age=card.age,
            sex="unknown",
            preferred_language=card.language or "en",
            uhid=uhid or placement.new_uhid(session, staff.hospital_id),
        )
        session.add(patient)
        session.flush()
    elif patient.uhid is None:
        patient.uhid = uhid or placement.new_uhid(session, staff.hospital_id)
    else:
        if card.age is not None:
            patient.age = card.age
        if card.language in get_lexicon().languages:
            patient.preferred_language = card.language
    if card.patient_phone and PHONE.match(card.patient_phone):
        patient.phone = card.patient_phone
    if card.carer_phone and PHONE.match(card.carer_phone):
        exists = session.scalar(
            select(Carer).where(Carer.patient_id == patient.id, Carer.phone == card.carer_phone)
        )
        if exists is None:
            session.add(
                Carer(
                    hospital_id=staff.hospital_id,
                    patient_id=patient.id,
                    name="Carer",
                    relation="family",
                    phone=card.carer_phone,
                    preferred_language=patient.preferred_language,
                )
            )
    return patient


# --- Reading a discharge back as a card ---------------------------------------------


def _load(session: Session, staff: Staff, discharge_id: uuid.UUID) -> Discharge:
    discharge = session.get(Discharge, discharge_id)
    if discharge is None or not permissions.can_see(staff, discharge):
        raise not_found("Discharge")
    if discharge.status is DischargeStatus.draft and discharge.removed_at is not None:
        raise not_found("Discharge")  # a discarded draft cannot be opened or edited again
    return discharge


load = _load


def discard_draft(session: Session, bus: EventBus, staff: Staff, discharge_id: uuid.UUID) -> None:
    """Delete a draft the doctor no longer wants. It was never sent, so nobody else saw it.

    It leaves every list and cannot be opened again; the row and its history stay in the
    database, like every other record. A case record it came from can be handed off again.
    """
    discharge = _load(session, staff, discharge_id)
    if discharge.status is not DischargeStatus.draft:
        raise AppError(
            409,
            "not_draft",
            "Only a draft can be deleted. A sent discharge is closed or removed instead.",
        )
    discharge.removed_at = datetime.now(UTC)
    discharge.removed_by_id = staff.id
    session.flush()
    bus.publish(
        session,
        DomainEvent(
            type=DRAFT_DISCARDED,
            hospital_id=discharge.hospital_id,
            discharge_id=discharge.id,
            actor_type=ActorType.nurse if staff.role is Role.nurse else ActorType.doctor,
            actor_id=staff.id,
            payload={"case_record_id": str(discharge.case_record_id)}
            if discharge.case_record_id
            else {},
        ),
    )  # for the router (the recovery brief)


def _card_of(session: Session, d: Discharge) -> tuple[DischargeCard, Patient]:
    patient = session.get(Patient, d.patient_id)
    template = session.get(Template, (d.template_id, d.template_version))
    assert patient is not None and template is not None
    carer = session.scalars(
        select(Carer)
        .where(Carer.patient_id == patient.id, Carer.phone.is_not(None))
        .order_by(Carer.created_at.desc())
    ).first()
    card = DischargeCard(
        patient_name=patient.name,
        age=patient.age,
        template_id=template.id,
        template_name=template.name,
        side=d.side,
        language=patient.preferred_language,
        carer_phone=carer.phone if carer else None,
        patient_phone=patient.phone,
        extra_instructions=list(d.extra_instructions),
        checked_medicines=list(d.checked_medicines or []),
        uhid=patient.uhid,
        ward_id=d.ward_id,
        consultant_id=d.doctor_id,
        bed=d.bed,
        admitted_on=d.admitted_on,
        source="summary" if d.source == "summary" else "dictation",
        diagnosis=d.diagnosis,
        allergies=list(d.allergies) if d.allergies is not None else None,
        conditions=list(d.conditions or []),
        allergy_checked=bool(d.allergy_checked),
        summary_text=d.summary_text,
    )
    return card, patient


def to_out(session: Session, d: Discharge) -> DischargeOut:
    card, patient = _card_of(session, d)
    options = template_options(session, d.hospital_id)
    # The pinned version stays valid even if a newer version exists.
    options = [o for o in options if o.id != d.template_id] + [
        TemplateOption(
            id=d.template_id,
            version=d.template_version,
            name=card.template_name or "",
            condition="",
        )
    ]
    template = session.get(Template, (d.template_id, d.template_version))
    unclear, hints = review(card.model_copy(), options, template)
    return DischargeOut(
        id=d.id,
        status=d.status,
        card=card,
        unclear_fields=unclear,
        hints=hints,
        patient=_patient_ref(patient),
        template_version=d.template_version,
        discharged_on=d.discharged_on,
        recovery_day=recovery_day(d.discharged_on),
        approved_at=d.approved_at,
        created_at=d.created_at,
        contacts=contacts_for(session, patient),
        placement=placement.placement(session, d, patient),
        can_remove=can_remove(d, template),
        removed_at=d.removed_at,
    )


# --- Use cases ----------------------------------------------------------------------


async def extract(
    session: Session, staff: Staff, providers: ProviderRegistry, transcript: str
) -> ExtractResponse:
    options = template_options(session, staff.hospital_id)
    data = ExtractDischargeInput(
        transcript=transcript,
        templates=[TemplateRef(name=o.name, condition=o.condition) for o in options],
    )
    result = await run_task(providers, "extract_discharge", data)
    extracted = result.output
    extras = list(extracted.extra_instructions)
    if result.source == Source.llm:
        # Safety net: an instruction the doctor said must never vanish. The rule engine reads
        # the same sentence; anything it found that the LLM left out is added back.
        extras += missing_extras(extras, rule_extract(data).extra_instructions)
    # The carer's number is a field, never an instruction line.
    extras = [e for e in extras if not is_phone_fragment(e)]
    # The card speaks to the patient: "He is diabetic" becomes "You are diabetic". The doctor
    # sees the rewritten line before approving.
    extras = [e if mentions_medicine(e) else to_second_person(e) for e in extras]
    phone = extracted.carer_phone
    if not phone and (found := find_phone(normalise(transcript))):
        phone = found[0]
    card = _clean(
        DischargeCard(
            patient_name=extracted.patient_name,
            age=extracted.age,
            template_name=extracted.template_name,
            side=extracted.side,
            language=extracted.language,
            carer_phone=phone,
            extra_instructions=extras,
        )
    )
    unclear, hints = review(card, options)
    # Keep anything the extractor itself was unsure about (a real LLM may flag more).
    flagged = (_field_name(f, card) for f in extracted.unclear_fields)
    # A number that passes our own check is never "unclear", whatever the model thought.
    valid_phone = bool(card.carer_phone and PHONE.match(card.carer_phone))
    unclear += [
        f for f in flagged if f and f not in unclear and not (f == "carer_phone" and valid_phone)
    ]
    matched = (
        _find_patient(session, staff.hospital_id, card.patient_name, card.age)
        if card.patient_name
        else None
    )
    return ExtractResponse(
        transcript=transcript,
        card=card,
        unclear_fields=unclear,
        matched_patient=_patient_ref(matched) if matched else None,
        hints=hints,
        source=result.source,
        needs_review=result.needs_review,
    )


# --- From the signed discharge summary ------------------------------------------------------


def medicine_line(med: SummaryMedicine) -> str:
    """One card line per summary medicine, in the shape the dose reminders read."""
    parts = [med.name, med.dose or "", med.frequency or ""]
    if med.duration_days:
        parts.append(f"for {med.duration_days} days")
    line = " ".join(p.strip() for p in parts if p and p.strip())
    if med.timing:
        line += f", {med.timing}"
    return line


def _same_medicine(name: str, template: Template | None) -> str | None:
    """The template medicine with the same first word ("Moxifloxacin ..."), if any."""
    if template is None:
        return None
    first = (normalise(name).split() or [""])[0]
    for med in template.medicines:
        tpl_name = str(med.get("name", ""))
        if first and first == (normalise(tpl_name).split() or [""])[0]:
            return tpl_name
    return None


def _plain(line: str) -> str:
    """A line compared without case or punctuation."""
    return " ".join(re.findall(r"[a-z0-9]+", normalise(line)))


def summary_card(
    summary: DischargeSummary, template: Template | None, language: str | None, text: str
) -> tuple[DischargeCard, dict[int, int], list[str]]:
    """The care card the summary describes, which summary medicine became which line, and
    notes for staff (e.g. a medicine the template already lists)."""
    lines: list[str] = []
    med_line: dict[int, int] = {}
    notes: list[str] = []
    for i, med in enumerate(summary.medicines):
        on_template = _same_medicine(med.name, template)
        if on_template and template is not None:
            tpl = next(m for m in template.medicines if m.get("name") == on_template)
            notes.append(
                f"{med.name}: the template already lists {on_template} "
                f"({', '.join(str(tpl.get(k)) for k in ('dose', 'frequency') if tpl.get(k))}). "
                "Check it matches the summary."
            )
            continue
        med_line[i] = len(lines)
        lines.append(medicine_line(med))
        if med.usual:
            notes.append(
                f"{med.name} is a medicine the patient already took; it stays on the card."
            )
    if summary.allergies:
        lines.append(allergy_line(summary.allergies))
    # Advice the template already gives ("Do not rub the operated eye") is said once.
    said = {_plain(x) for x in (template.dos + template.donts if template else [])}
    for advice in summary.instructions:
        line = to_second_person(advice) if advice.strip() else ""
        if not line:
            continue
        if _plain(line) in said:
            notes.append(f'"{line}" is already on the template; it is said once.')
            continue
        said.add(_plain(line))
        lines.append(line)
    if summary.follow_up:
        lines.append(f"Your follow-up visit: {summary.follow_up}")
    diagnosis = "; ".join(x for x in (summary.diagnosis, summary.procedure) if x) or None
    card = DischargeCard(
        patient_name=summary.patient_name,
        age=summary.age,
        template_name=summary.template_name,
        side=summary.side,
        language=language,
        patient_phone=summary.patient_phone,
        extra_instructions=lines,
        source="summary",
        diagnosis=diagnosis[:500] if diagnosis else None,
        allergies=list(summary.allergies) if summary.allergies_recorded else None,
        conditions=list(summary.conditions),
        summary_text=text[:20000],
    )
    return card, med_line, notes


async def extract_summary(
    session: Session,
    staff: Staff,
    providers: ProviderRegistry,
    data: bytes,
    content_type: str,
) -> ExtractResponse:
    """A photo, PDF or the text of the signed summary -> a draft card. Nothing is saved."""
    document = await summary_text(providers, data, content_type)
    return await _summary_draft(session, staff, providers, document)


async def extract_summary_pages(
    session: Session,
    staff: Staff,
    providers: ProviderRegistry,
    pages: list[tuple[bytes, str]],
) -> ExtractResponse:
    """Every page of the summary -> one draft card, read only once all pages are in."""
    document = await pages_text(providers, pages)
    return await _summary_draft(session, staff, providers, document)


async def _summary_draft(
    session: Session, staff: Staff, providers: ProviderRegistry, document: DocumentText
) -> ExtractResponse:
    options = template_options(session, staff.hospital_id)
    result = await run_task(
        providers,
        "extract_summary",
        ExtractSummaryInput(
            summary_text=document.text,
            templates=[TemplateRef(name=o.name, condition=o.condition) for o in options],
        ),
    )
    summary: DischargeSummary = result.output
    # A medicine the text does not back up (name, dose or frequency) is never taken on trust.
    unbacked = unfound(summary, document.text)
    for i, _ in unbacked:
        if f"medicines[{i}]" not in summary.unclear_fields:
            summary.unclear_fields.append(f"medicines[{i}]")
    matched = (
        _find_patient(session, staff.hospital_id, summary.patient_name, summary.age)
        if summary.patient_name
        else None
    )
    # The language was captured at registration (or an earlier stay); summaries rarely say it.
    language = matched.preferred_language if matched else None
    match = None
    if summary.template_name:
        wanted = normalise(summary.template_name)
        match = next((o for o in options if normalise(o.name) == wanted), None)
    template = session.get(Template, (match.id, match.version)) if match else None
    card, med_line, notes = summary_card(summary, template, language, document.text)
    card = _clean(card)
    unclear, hints = review(card, options, template)
    for flag in summary.unclear_fields:
        field = flag.strip()
        if m := re.fullmatch(r"medicines\[(\d+)\]", field):
            line = med_line.get(int(m.group(1)))
            field = f"extra_instructions[{line}]" if line is not None else ""
        elif field == "diagnosis":
            notes.append("The diagnosis could not be read: check it against the summary.")
            field = ""
        else:
            field = _field_name(field, card) or ""
        if (
            field
            and field not in unclear
            and not (field == "allergies" and card.allergies is not None)
        ):
            unclear.append(field)
    notes += [
        f"{summary.medicines[i].name}: the {what} was not found in the summary. Check it."
        for i, what in unbacked
    ]
    if document.read_via == "photo":
        notes.insert(0, "Read from a photo: check every line against the printed summary.")
    return ExtractResponse(
        transcript=document.text,
        card=card,
        unclear_fields=unclear,
        matched_patient=_patient_ref(matched) if matched else None,
        hints=hints,
        source=result.source,
        needs_review=result.needs_review,
        read_via=document.read_via,
        notes=notes,
    )


def _store_summary_fields(discharge: Discharge, card: DischargeCard) -> None:
    discharge.source = card.source
    discharge.diagnosis = (card.diagnosis or "").strip() or None
    discharge.allergies = (
        [a.strip() for a in card.allergies if a.strip()] if card.allergies is not None else None
    )
    discharge.conditions = [c.strip() for c in card.conditions if c.strip()]
    discharge.allergy_checked = card.allergy_checked
    discharge.summary_text = card.summary_text


def create_draft(session: Session, staff: Staff, card: DischargeCard) -> DischargeOut:
    card = _clean(card)
    options = template_options(session, staff.hospital_id)
    template = _resolve_template(card, options)
    if not card.patient_name or template is None:
        raise AppError(
            422,
            "missing_required",
            "A draft needs at least the patient's name and a template.",
            {"unclear_fields": unclear_fields(card, options)},
        )
    _check_phones(card, options)
    patient = _upsert_patient(session, staff, card)
    discharge = Discharge(
        hospital_id=staff.hospital_id,
        patient_id=patient.id,
        doctor_id=staff.id,  # placement.place() sets the treating consultant
        template_id=template.id,
        template_version=template.version,
        side=card.side,
        extra_instructions=card.extra_instructions,
        checked_medicines=card.checked_medicines,
        discharged_on=today(),
        status=DischargeStatus.draft,
    )
    _store_summary_fields(discharge, card)
    placement.place(session, staff, discharge, card)
    session.add(discharge)
    session.flush()
    return to_out(session, discharge)


def update_draft(
    session: Session, staff: Staff, discharge_id: uuid.UUID, card: DischargeCard
) -> DischargeOut:
    discharge = _load(session, staff, discharge_id)
    if discharge.status is not DischargeStatus.draft:
        raise AppError(409, "not_draft", "This discharge was already sent and cannot be edited.")
    card = _clean(card)
    options = template_options(session, staff.hospital_id)
    template = _resolve_template(card, options)
    if not card.patient_name or template is None:
        raise AppError(
            422,
            "missing_required",
            "A draft needs at least the patient's name and a template.",
            {"unclear_fields": unclear_fields(card, options)},
        )
    _check_phones(card, options)
    patient = _upsert_patient(session, staff, card)
    discharge.patient_id = patient.id
    discharge.template_id = template.id
    discharge.template_version = template.version
    discharge.side = card.side
    discharge.extra_instructions = card.extra_instructions
    discharge.checked_medicines = card.checked_medicines
    _store_summary_fields(discharge, card)
    placement.place(session, staff, discharge, card)
    session.flush()
    return to_out(session, discharge)


def approve(
    session: Session,
    staff: Staff,
    bus: EventBus,
    discharge_id: uuid.UUID,
    consent: ApproveIn | None = None,
    consent_version: str = "2026-12-v1",
) -> ApproveResult:
    discharge = _load(session, staff, discharge_id)
    if discharge.status is not DischargeStatus.draft:
        return ApproveResult(outcome="already_approved", discharge=to_out(session, discharge))
    patient = session.get(Patient, discharge.patient_id)
    assert patient is not None
    given = consent is not None and consent.consent_by and consent.consent_method
    if patient.consent_at is None and not given:
        raise AppError(
            422,
            "consent_needed",
            "Read the consent line to the patient or carer and record their answer first.",
        )

    current = to_out(session, discharge)
    if current.unclear_fields:
        raise AppError(
            422,
            "unclear_fields",
            "Fix the highlighted fields before approving.",
            {"unclear_fields": current.unclear_fields},
        )

    # Atomic claim: only one request can move draft -> sent, so a double tap sends once.
    result = session.execute(
        update(Discharge)
        .where(Discharge.id == discharge.id, Discharge.status == DischargeStatus.draft)
        .values(status=DischargeStatus.sent, approved_at=datetime.now(UTC))
        .execution_options(synchronize_session=False)
    )
    claimed = cast(CursorResult[Any], result).rowcount
    session.refresh(discharge)
    if not claimed:
        return ApproveResult(outcome="already_approved", discharge=to_out(session, discharge))
    # Dictated medicines join the card's medicine list and get dose reminders.
    template = session.get(Template, (discharge.template_id, discharge.template_version))
    default_days = (template.follow_up_day if template else None) or 7
    discharge.extra_medicines = [
        {**med, "duration_days": med["duration_days"] or default_days}
        for med in (parse(e) for e in discharge.extra_instructions)
        if med is not None
    ]
    if given and consent is not None:
        patient.consent_at = datetime.now(UTC)
        patient.consent_version = consent_version
        patient.consent_by = consent.consent_by
        patient.consent_method = consent.consent_method

    carers = session.scalars(select(Carer.id).where(Carer.patient_id == discharge.patient_id)).all()
    bus.publish(
        session,
        DomainEvent(
            type=DISCHARGE_APPROVED,
            hospital_id=discharge.hospital_id,
            discharge_id=discharge.id,
            actor_type=ActorType.nurse if staff.role is Role.nurse else ActorType.doctor,
            actor_id=staff.id,
            payload={
                "source": discharge.source or "dictation",
                "allergies": discharge.allergies,
                "patient_id": str(discharge.patient_id),
                "carer_ids": [str(c) for c in carers],
                "template_id": str(discharge.template_id),
                "template_version": discharge.template_version,
                "language": current.patient.preferred_language,
                "extra_instructions": list(discharge.extra_instructions),
                "extra_medicines": list(discharge.extra_medicines),
                "consent": {
                    "by": patient.consent_by,
                    "method": patient.consent_method,
                    "version": patient.consent_version,
                    "at": patient.consent_at.isoformat() if patient.consent_at else None,
                },
            },
        ),
    )
    return ApproveResult(outcome="approved", discharge=to_out(session, discharge))


def get_discharge(session: Session, staff: Staff, discharge_id: uuid.UUID) -> DischargeOut:
    return to_out(session, _load(session, staff, discharge_id))


def _report_summary(
    session: Session, hospital_id: uuid.UUID
) -> dict[uuid.UUID, tuple[int, Report]]:
    """Per discharge: confirmed reports not yet seen, and the latest confirmed report."""
    rows = session.scalars(
        select(Report)
        .where(Report.hospital_id == hospital_id, Report.confirmed_by_patient.is_(True))
        .order_by(Report.created_at)
    )
    out: dict[uuid.UUID, tuple[int, Report]] = {}
    for r in rows:
        unseen = out.get(r.discharge_id, (0, r))[0] + (r.status is ReportStatus.new)
        out[r.discharge_id] = (unseen, r)
    return out


def _open_alerts(
    session: Session, discharge_ids: list[uuid.UUID]
) -> dict[uuid.UUID, tuple[datetime, Report | None]]:
    """Per alerting discharge: when the latest alert came in and its alert report.

    The alert event's time when there is one, else the alert report's own time."""
    if not discharge_ids:
        return {}
    since: dict[uuid.UUID, datetime] = {}
    for event in session.scalars(
        select(Event)
        .where(Event.discharge_id.in_(discharge_ids), Event.type == REPORT_ALERT)
        .order_by(Event.created_at)
    ):
        assert event.discharge_id is not None
        since[event.discharge_id] = event.created_at
    latest: dict[uuid.UUID, Report] = {}
    for report in session.scalars(
        select(Report)
        .where(
            Report.discharge_id.in_(discharge_ids),
            Report.type == ReportType.alert,
            Report.confirmed_by_patient.is_(True),
        )
        .order_by(Report.created_at)
    ):
        latest[report.discharge_id] = report
    out: dict[uuid.UUID, tuple[datetime, Report | None]] = {}
    for discharge_id in discharge_ids:
        alert_report = latest.get(discharge_id)
        when = since.get(discharge_id) or (alert_report.created_at if alert_report else None)
        if when is not None:
            out[discharge_id] = (when, alert_report)
    return out


def _utc(value: datetime) -> datetime:
    return value if value.tzinfo else value.replace(tzinfo=UTC)


def _escalations(session: Session, discharge_ids: list[uuid.UUID]) -> dict[uuid.UUID, Event]:
    """The latest escalation per discharge (checked against the alert's start below)."""
    out: dict[uuid.UUID, Event] = {}
    if not discharge_ids:
        return out
    for event in session.scalars(
        select(Event)
        .where(Event.discharge_id.in_(discharge_ids), Event.type == ALERT_ESCALATED)
        .order_by(Event.created_at)
    ):
        assert event.discharge_id is not None
        out[event.discharge_id] = event
    return out


def _alert_fields(
    alert: tuple[datetime, Report | None] | None, escalation: Event | None = None
) -> dict[str, object]:
    if alert is None:
        return {}
    since, report = alert
    escalated = (
        str(escalation.payload.get("to"))
        if escalation is not None and _utc(escalation.created_at) >= _utc(since)
        else None
    )
    text = escalation.payload.get("text") if escalated and escalation is not None else None
    return {
        "alert_escalated_to": escalated,
        "alert_escalated_text": str(text) if text else None,
        "alert_since": since if since.tzinfo else since.replace(tzinfo=UTC),
        "alert_report_id": report.id if report else None,
        "alert_opened": bool(report and report.status is not ReportStatus.new),
    }


def _card_heard(session: Session, discharge_ids: list[uuid.UUID]) -> set[uuid.UUID]:
    """Discharges whose care-card voice note has been played at least once."""
    if not discharge_ids:
        return set()
    return set(
        session.scalars(
            select(Message.discharge_id).where(
                Message.discharge_id.in_(discharge_ids),
                Message.kind == MessageKind.instructions,
                Message.played_at.is_not(None),
            )
        )
    )


OPEN_FOR_CLOSE = (DischargeStatus.sent, DischargeStatus.understood, DischargeStatus.needs_followup)


DEFAULT_CARE_DAYS = 14  # a template without a follow-up day


def can_remove(d: Discharge, t: Template | None) -> bool:
    """Closed, or past the follow-up day, with no open alert (the same rule as outcomes)."""
    if d.removed_at is not None or d.status in (DischargeStatus.draft, DischargeStatus.alert):
        return False
    if d.status is DischargeStatus.closed:
        return True
    days = (t.follow_up_day if t else None) or DEFAULT_CARE_DAYS
    return recovery_day(d.discharged_on) > days


def _ready_to_close(d: Discharge, t: Template, new_reports: int, grace_days: int) -> bool:
    """Past the follow-up day (plus a few days' grace), with no alert and no unread report."""
    if d.status not in OPEN_FOR_CLOSE or new_reports or t.follow_up_day is None:
        return False
    return recovery_day(d.discharged_on) > t.follow_up_day + grace_days


def _places(
    session: Session, discharges: list[Discharge]
) -> dict[uuid.UUID, tuple[str | None, str | None, str | None]]:
    """Per discharge: branch code, ward name and consultant, in three queries."""
    branches = {b.id: b.short_code for b in session.scalars(select(Branch))}
    wards = {w.id: w.name for w in session.scalars(select(Ward))}
    doctor_ids = {d.doctor_id for d in discharges}
    doctors = {
        u.id: display_name(u) for u in session.scalars(select(User).where(User.id.in_(doctor_ids)))
    }
    return {
        d.id: (
            branches.get(d.branch_id) if d.branch_id else None,
            wards.get(d.ward_id) if d.ward_id else None,
            doctors.get(d.doctor_id),
        )
        for d in discharges
    }


def list_discharges(
    session: Session,
    staff: Staff,
    status: DischargeStatus | None,
    q: str | None = None,
    close_grace_days: int = 3,
    view: permissions.View | None = None,
    branch_id: uuid.UUID | None = None,
    department_id: uuid.UUID | None = None,
) -> list[DischargeListItem]:
    """The dashboard: the person's own patients, department, ward, branch or the whole group
    (core/permissions.py), alerts first."""
    query = (
        select(Discharge, Patient, Template)
        .join(Patient, Patient.id == Discharge.patient_id)
        .join(
            Template,
            (Template.id == Discharge.template_id)
            & (Template.version == Discharge.template_version),
        )
        .where(permissions.discharge_scope(staff, view, branch_id, department_id))
        .where(Discharge.removed_at.is_(None))
    )
    if status is not None:
        query = query.where(Discharge.status == status)
    if q and q.strip():
        text = q.strip().lower()
        query = query.where(
            func.lower(Patient.name).contains(text) | (func.lower(Patient.uhid) == text)
        )
    rows = session.execute(query).all()
    reports = _report_summary(session, staff.hospital_id)
    heard = _card_heard(session, [d.id for d, _, _ in rows])
    alerting = [d.id for d, _, _ in rows if d.status is DischargeStatus.alert]
    alerts = _open_alerts(session, alerting)
    escalations = _escalations(session, alerting)
    places = _places(session, [d for d, _, _ in rows])
    items = [
        DischargeListItem(
            id=d.id,
            status=d.status,
            patient_name=p.name,
            age=p.age,
            language=p.preferred_language,
            template_name=t.name,
            discharged_on=d.discharged_on,
            recovery_day=recovery_day(d.discharged_on),
            approved_at=d.approved_at,
            new_reports=reports[d.id][0] if d.id in reports else 0,
            latest_report_id=reports[d.id][1].id if d.id in reports else None,
            latest_report_type=reports[d.id][1].type if d.id in reports else None,
            # Still at "sent" (no teach-back, no report) and the voice note never played.
            card_unheard=d.status is DischargeStatus.sent and d.id not in heard,
            **_alert_fields(alerts.get(d.id), escalations.get(d.id)),
            ready_to_close=_ready_to_close(
                d, t, reports[d.id][0] if d.id in reports else 0, close_grace_days
            ),
            can_remove=can_remove(d, t),
            uhid=p.uhid,
            branch_code=places[d.id][0],
            ward=places[d.id][1],
            bed=d.bed,
            consultant=places[d.id][2],
        )
        for d, p, t in rows
    ]
    items.sort(
        key=lambda i: (
            STATUS_ORDER[i.status],
            -(i.approved_at or datetime.min.replace(tzinfo=UTC)).timestamp(),
        )
    )
    return items
