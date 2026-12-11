"""The recovery brief: what happened at home, in English, for the doctor at the follow-up visit.

Read out it takes about 30 seconds. It is assembled from the audit trail (events, reports,
reminders), never by an LLM, so every sentence traces back to something recorded.
"""

import uuid
from datetime import UTC, date, datetime
from typing import Literal

from pydantic import Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.events import ALERT_HANDLED, TEACHBACK_SCORED
from app.core.models import (
    ActorType,
    Carer,
    Discharge,
    Event,
    JobStatus,
    Message,
    MessageKind,
    Patient,
    Report,
    ReportStatus,
    ReportType,
    ScheduledJob,
    Template,
)
from app.modules.discharges.schemas import Schema

Tone = Literal["alert", "warn", "ok", "info"]
ACTIONS = {
    "called_patient": "called the patient",
    "called_carer": "called the carer",
    "asked_to_come_in": "asked them to come in",
    "sent_to_emergency": "sent them to emergency",
    "no_action_needed": "no action was needed",
}
MAX_REPORTS = 3


class BriefLine(Schema):
    label: str
    text: str
    tone: Tone = "info"


class RecoveryBrief(Schema):
    discharge_id: uuid.UUID
    generated_at: datetime
    text: str  # the whole brief as one paragraph, to read out or paste into notes
    lines: list[BriefLine] = Field(default_factory=list)
    open_items: list[str] = Field(default_factory=list)


def _day(discharged_on: date, when: datetime) -> int:
    return max(1, (when.date() - discharged_on).days + 1)


def _aware(value: datetime) -> datetime:
    return value if value.tzinfo else value.replace(tzinfo=UTC)


def _plural(n: int, word: str) -> str:
    return f"{n} {word}{'' if n == 1 else 's'}"


def _who(actor: ActorType | str | None) -> str:
    return "the carer" if str(getattr(actor, "value", actor)) == "carer" else "the patient"


def _teachback(events: list[Event], labels: dict[str, str], status: str) -> BriefLine:
    tries = [e for e in events if e.type == TEACHBACK_SCORED]
    if not tries:
        if status == "understood":
            return BriefLine(label="Teach-back", text="Understood.", tone="ok")
        return BriefLine(label="Teach-back", text="Not done yet.", tone="warn")
    last = tries[-1]
    outcome = str(last.payload.get("outcome"))
    who = _who(last.actor_type)
    missed = [labels.get(i, i) for i in last.payload.get("missed_flag_ids", [])]
    count = len(tries)
    if outcome == "understood":
        text = f"Understood, on try {count}, answered by {who}."
        tone: Tone = "ok"
    elif outcome == "needs_followup":
        text = f"Needs follow-up after {_plural(count, 'try')}, answered by {who}."
        tone = "warn"
    else:
        text = f"In progress ({_plural(count, 'try')} so far, answered by {who})."
        tone = "warn"
    if missed and outcome != "understood":
        text += f" Missed: {', '.join(missed).lower()}."
    return BriefLine(label="Teach-back", text=text, tone=tone)


def _report_text(r: Report, d: Discharge, flags: dict[str, str]) -> str:
    said = (r.report_json or {}).get("summary_en") or r.translation_en or r.transcript_native
    named = [flags[i].lower() for i in r.matched_flag_ids if i in flags]
    by = " (by carer)" if r.reported_by is ActorType.carer else ""
    detail = f": {', '.join(named)}" if named else ""
    quote = str(said).strip().rstrip(".")
    return f'day {_day(d.discharged_on, _aware(r.created_at))}{by}{detail}, "{quote}"'


def build_brief(session: Session, discharge: Discharge) -> RecoveryBrief:
    d = discharge
    patient = session.get(Patient, d.patient_id)
    template = session.get(Template, (d.template_id, d.template_version))
    assert patient is not None and template is not None
    now = datetime.now(UTC)
    day = _day(d.discharged_on, now)
    flags = {str(f["id"]): str(f["label_en"]) for f in template.red_flags}
    minors = {str(m["id"]): str(m["symptom_en"]) for m in template.minor_symptoms}
    events = list(
        session.scalars(
            select(Event).where(Event.discharge_id == d.id).order_by(Event.created_at, Event.id)
        )
    )
    reports = list(
        session.scalars(
            select(Report)
            .where(Report.discharge_id == d.id, Report.confirmed_by_patient.is_(True))
            .order_by(Report.created_at)
        )
    )
    doses = list(
        session.scalars(
            select(ScheduledJob).where(
                ScheduledJob.discharge_id == d.id,
                ScheduledJob.kind == "dose",
                ScheduledJob.status == JobStatus.done,
            )
        )
    )
    heard = session.scalar(
        select(Message.id).where(
            Message.discharge_id == d.id,
            Message.kind == MessageKind.instructions,
            Message.played_at.is_not(None),
        )
    )
    has_carer = session.scalar(select(Carer.id).where(Carer.patient_id == patient.id))

    lines: list[BriefLine] = []
    open_items: list[str] = []

    what = d.diagnosis or template.name + (f", {d.side} side" if d.side else "")
    age = f", {patient.age}" if patient.age is not None else ""
    follow = f" (follow-up due day {template.follow_up_day})" if template.follow_up_day else ""
    lines.append(BriefLine(label="Patient", text=f"{patient.name}{age}. Day {day}{follow}."))
    lines.append(BriefLine(label="Discharged for", text=what))
    background = []
    if d.allergies:
        background.append(f"allergic to {', '.join(d.allergies)}")
    if d.conditions:
        background.append(", ".join(d.conditions))
    if background:
        joined = "; ".join(background)
        lines.append(BriefLine(label="Background", text=joined[:1].upper() + joined[1:] + "."))

    lines.append(_teachback(events, flags, d.status.value))

    alerts = [r for r in reports if r.type is ReportType.alert]
    minor = [r for r in reports if r.type is ReportType.minor]
    general = [r for r in reports if r.type is ReportType.general]
    if alerts:
        handled = [e for e in events if e.type == ALERT_HANDLED]
        parts = [_report_text(r, d, flags) for r in alerts[-MAX_REPORTS:]]
        text = f"{_plural(len(alerts), 'alert')}: " + "; ".join(parts) + "."
        if handled:
            action = ACTIONS.get(str(handled[-1].payload.get("action")), "handled")
            text += f" Last one handled: {action}."
        lines.append(BriefLine(label="Red flags", text=text, tone="alert"))
    else:
        lines.append(BriefLine(label="Red flags", text="None reported.", tone="ok"))
    if minor:
        parts = []
        for r in minor[-MAX_REPORTS:]:
            names = ", ".join(minors.get(i, i).lower() for i in r.matched_minor_ids) or "minor"
            sent = "remedy sent" if r.status is ReportStatus.remedy_sent else "no remedy sent"
            parts.append(f"day {_day(d.discharged_on, _aware(r.created_at))} {names} ({sent})")
        lines.append(
            BriefLine(
                label="Minor problems", text=f"{_plural(len(minor), 'report')}: {'; '.join(parts)}."
            )
        )
    if general:
        lines.append(BriefLine(label="Other messages", text=f"{_plural(len(general), 'message')}."))

    if doses:
        taken = sum(1 for j in doses if j.payload.get("taken_at"))
        tone: Tone = "ok" if taken >= 0.8 * len(doses) else "warn"
        lines.append(
            BriefLine(
                label="Medicines",
                text=f"{taken} of {_plural(len(doses), 'dose reminder')} marked taken.",
                tone=tone,
            )
        )
    lines.append(
        BriefLine(
            label="Care card",
            text=("Voice note played." if heard else "Voice note never played.")
            + (" A carer is linked." if has_carer else " No carer linked."),
            tone="ok" if heard else "warn",
        )
    )

    unseen = [r for r in reports if r.status is ReportStatus.new]
    if unseen:
        open_items.append(f"{_plural(len(unseen), 'report')} not yet opened by the team.")
    if d.status.value == "alert":
        open_items.append("An alert is still open.")
    if d.status.value == "needs_followup":
        open_items.append("Go over the warning signs again: teach-back was not passed.")

    sentences = [f"{line.label}: {line.text}" for line in lines]
    sentences += open_items or ["Nothing open."]
    return RecoveryBrief(
        discharge_id=d.id,
        generated_at=now,
        text=" ".join(s if s.endswith(".") else f"{s}." for s in sentences),
        lines=lines,
        open_items=open_items,
    )
