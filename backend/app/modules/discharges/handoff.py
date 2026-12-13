"""Case record -> draft care card.

The record (from the phone's photos) holds everything the pages say; only its Patient fields
become the card. The card goes through the same builder and checks as a snapped summary, so
the template, allergy, medicine and consent rules all still apply before anything is sent.
"""

import re
import uuid

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.ai.tasks.extract_case_record import record as rec_tools
from app.ai.tasks.extract_case_record.schema import CaseRecord, PageText, joined_text
from app.core import permissions
from app.core.context import Staff
from app.core.errors import AppError
from app.core.events import CASE_RECORD_HANDED_OFF, DomainEvent, EventBus
from app.core.models import (
    ActorType,
    CasePage,
    CaseRecordRow,
    CaseRecordStatus,
    Discharge,
    DischargeStatus,
    Role,
    Template,
)
from app.modules.discharges import service
from app.modules.discharges.schemas import CaseHandOff, DischargeOut, ExtractResponse
from app.rules.languages import is_supported
from app.rules.text import normalise

# A card tells someone at home what to do; these discharges have no one to send it to.
NO_CARD = {
    "death": "No care card is made after a death.",
    "absconded": "The patient left without a discharge, so there is no one to send a card to.",
}


def _record(session: Session, staff: Staff, record_id: uuid.UUID) -> CaseRecordRow:
    row = session.get(CaseRecordRow, record_id)
    if row is None or row.hospital_id != staff.hospital_id:
        raise AppError(404, "not_found", "That case record was not found.")
    return row


def _page_text(session: Session, row: CaseRecordRow) -> str:
    pages = session.scalars(
        select(CasePage).where(CasePage.upload_id == row.upload_id).order_by(CasePage.n)
    ).all()
    return joined_text([PageText(n=p.n, text=p.text) for p in pages if p.text])


def _language(rec: CaseRecord, matched_language: str | None) -> str:
    wanted = (rec.preferred_language or "").strip().lower() or matched_language
    if not wanted:
        raise AppError(
            422,
            "language_needed",
            "Choose the language the patient wants the card in.",
            {"fields": ["preferred_language"]},
        )
    if not is_supported(wanted):
        raise AppError(
            422,
            "language_needed",
            f'"{wanted}" is not a language CareVoice speaks. Choose another.',
            {"fields": ["preferred_language"]},
        )
    return wanted


def to_draft(session: Session, bus: EventBus, staff: Staff, record_id: uuid.UUID) -> CaseHandOff:
    """Build the draft card from the record's Patient fields (once; again returns the same)."""
    permissions.require(staff, "prepare_discharge")
    row = _record(session, staff, record_id)
    rec = CaseRecord.model_validate(row.data)
    text = _page_text(session, row)

    if row.discharge_id is not None:
        discharge = session.get(Discharge, row.discharge_id)
        if discharge is None or discharge.status is not DischargeStatus.draft:
            raise AppError(409, "already_sent", "This record's care card was already approved.")
        out = service.to_out(session, discharge)
        return CaseHandOff(discharge=out, read=_read(out, text, []))
    if row.status is CaseRecordStatus.approved:
        raise AppError(409, "already_sent", "This record's care card was already approved.")
    if rec.discharge_type in NO_CARD:
        raise AppError(422, "no_card", NO_CARD[rec.discharge_type])

    # Allergies stay open on purpose: the draft's own approval check asks for them.
    missing = [p for p in rec_tools.missing_required(rec) if p != "allergies"]
    if missing:
        raise AppError(
            422,
            "record_incomplete",
            "Fill the yellow fields before making the care card.",
            {"fields": missing},
        )

    summary = rec_tools.to_summary(rec)
    options = service.template_options(session, staff.hospital_id)
    matched = (
        service._find_patient(session, staff.hospital_id, summary.patient_name, summary.age)
        if summary.patient_name
        else None
    )
    language = _language(rec, matched.preferred_language if matched else None)
    match = None
    if summary.template_name:
        wanted = normalise(summary.template_name)
        match = next((o for o in options if normalise(o.name) == wanted), None)
    template = session.get(Template, (match.id, match.version)) if match else None
    card, med_line, notes = service.summary_card(summary, template, language, text)
    if rec.admitted_at:
        card.admitted_on = rec.admitted_at.date()
    if rec.bed:
        card.bed = rec.bed.strip()[:10] or None

    out = service.create_draft(session, staff, card)
    discharge = session.get(Discharge, out.id)
    assert discharge is not None
    discharge.case_record_id = row.id
    row.discharge_id = out.id
    bus.publish(
        session,
        DomainEvent(
            type=CASE_RECORD_HANDED_OFF,
            hospital_id=staff.hospital_id,
            discharge_id=out.id,
            actor_type=ActorType.nurse if staff.role is Role.nurse else ActorType.doctor,
            actor_id=staff.id,
            payload={"record_id": str(row.id), "upload_id": str(row.upload_id)},
        ),
    )

    # A medicine the record still flags (e.g. a dose not found on any page) stays yellow.
    kept = [i for i, m in enumerate(rec.discharge_medicines) if m.status != "stop"]
    flagged: list[str] = []
    for path in row.unclear_fields or []:
        if m := re.match(r"discharge_medicines\[(\d+)\]", path):
            i = int(m.group(1))
            if i in kept and (line := med_line.get(kept.index(i))) is not None:
                field = f"extra_instructions[{line}]"
                if field not in flagged:
                    flagged.append(field)
    pages = len({int(n) for n in re.findall(r"--- page (\d+) ---", text)}) or 1
    notes.insert(0, f"Made from the case record ({pages} {'page' if pages == 1 else 'pages'}).")
    read = _read(out, text, notes, flagged)
    # The same patient check as the photo flow: the doctor sees they are adding to a known record.
    read.matched_patient = service._patient_ref(matched) if matched else None
    return CaseHandOff(discharge=out, read=read)


def _read(
    out: DischargeOut, text: str, notes: list[str], flagged: list[str] | None = None
) -> ExtractResponse:
    unclear = list(out.unclear_fields)
    unclear += [f for f in flagged or [] if f not in unclear]
    return ExtractResponse(
        transcript=text,
        card=out.card,
        unclear_fields=unclear,
        matched_patient=None,
        hints=out.hints,
        source="case_record",
        needs_review=False,
        read_via="case_record",
        notes=notes,
    )
