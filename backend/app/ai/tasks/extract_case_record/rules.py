"""Rule reading of a case record (demo mode, and the fallback when the LLM fails).

It reuses the discharge summary reader heading by heading, then adds the episode lines a
printed summary carries (dates, consultant, hospital number, condition at discharge). What
it cannot read stays empty and is listed in unclear_fields; nothing is guessed.
"""

import re
from datetime import date, datetime

from app.ai.tasks.extract_case_record.record import missing_required
from app.ai.tasks.extract_case_record.schema import (
    CaseRecord,
    ExtractCaseRecordInput,
    Medicine,
    PageText,
    PastCondition,
    Procedure,
)
from app.ai.tasks.extract_summary.rules import _BULLET, extract_summary, sections
from app.ai.tasks.extract_summary.schema import ExtractSummaryInput, SummaryMedicine

_DATE = re.compile(r"\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})\b")
_LINE = {
    "admitted_at": re.compile(r"date of admission\s*[:\-]\s*([^\n]+?)(?:\s{3,}|$)", re.I | re.M),
    "discharged_at": re.compile(r"date of discharge\s*[:\-]\s*([^\n]+?)(?:\s{3,}|$)", re.I | re.M),
    "treating": re.compile(
        r"^\s*(?:treating )?consultant\s*[:\-]\s*([^\n]+?)(?:\s{3,}|$)", re.I | re.M
    ),
    "uhid": re.compile(
        r"(?:hospital no|uhid|mrn|reg(?:istration)? no)\.?\s*[:\-]\s*([A-Za-z0-9/-]+)", re.I
    ),
    "ip": re.compile(r"\b(?:ip|ipd) no\.?\s*[:\-]\s*([A-Za-z0-9/-]+)", re.I),
    "ward": re.compile(r"\bward\s*[:\-]\s*([A-Za-z0-9/ -]+?)(?:\s{2,}|$)", re.I | re.M),
    "bed": re.compile(r"\bbed(?: no)?\.?\s*[:\-]\s*([A-Za-z0-9/-]+)", re.I),
    "condition": re.compile(r"condition (?:at|on) discharge\s*[:\-]\s*([^\n]+)", re.I),
    "course": re.compile(r"course in (?:the )?hospital\s*[:\-]\s*([^\n]+)", re.I),
}
_CONDITIONS = ("stable", "improved", "unchanged", "referred")
_TIMING = {"after food": "after_food", "before food": "before_food", "with food": "with_food"}
_PAREN_SPECIALTY = re.compile(r"\(([^)]+)\)")


def parse_date(text: str | None) -> date | None:
    """dd/mm/yyyy as Indian summaries write it (never mm/dd)."""
    if not text:
        return None
    m = _DATE.search(text)
    if not m:
        return None
    day, month, year = (int(x) for x in m.groups())
    if year < 100:
        year += 2000
    try:
        return date(year, month, day)
    except ValueError:
        return None


def _medicine(med: SummaryMedicine, raw: str) -> Medicine:
    timing = med.timing or ""
    site = None
    if m := re.search(r"\bin (?:the )?((?:right|left|both|operated) eyes?)\b", timing, re.I):
        site = m.group(1).lower()
    as_written = None
    for code in ("BD", "BID", "TDS", "TID", "QID", "OD", "HS", "SOS", "1-0-1", "1-1-1", "0-0-1"):
        if re.search(rf"(?<![\w-]){re.escape(code)}(?![\w-])", raw, re.I):
            as_written = code
            break
    form = None
    low = raw.lower()
    if low.startswith(("tab", "tablet")):
        form = "tablet"
    elif low.startswith(("cap", "capsule")):
        form = "capsule"
    elif low.startswith(("e/d", "eye drop", "drop", "gtt")):
        form = "drops"
    elif low.startswith(("syp", "syr", "syrup")):
        form = "syrup"
    elif low.startswith(("inj",)):
        form = "injection"
    elif low.startswith(("oint",)):
        form = "ointment"
    return Medicine(
        name=med.name,
        form=form,
        dose=med.dose,
        frequency=med.frequency,
        frequency_as_written=as_written,
        timing=_TIMING.get(timing.lower()),
        route_site=site,
        duration_days=med.duration_days,
        status="continue" if med.usual else None,
    )


def _flat(text: str) -> str:
    return " ".join(re.findall(r"[a-z0-9]+", text.lower()))


def _page_of(pages: list[PageText], *needles: str | None) -> int | None:
    """The page a value was read from: the page holding the whole value, else the page holding
    all its words, else its longest word."""
    for needle in needles:
        flat = _flat(needle or "")
        words = [w for w in flat.split() if len(w) >= 3]
        if not words:
            continue
        texts = [(page.n, _flat(page.text)) for page in pages]
        longest = max(words, key=len)
        for n, page_text in texts:
            if f" {flat} " in f" {page_text} ":
                return n
        for n, page_text in texts:
            if set(words) <= set(page_text.split()):
                return n
        for n, page_text in texts:
            if longest in page_text:
                return n
    return pages[0].n if len(pages) == 1 else None


def _line_for(name: str, lines: list[str]) -> str:
    """The printed medicine line a medicine was read from (for its form and as-written code)."""
    first = (re.findall(r"[a-z]{3,}", name.lower()) or [""])[0]
    for raw in lines:
        if first and first in raw.lower():
            return _BULLET.sub("", raw).strip()
    return name


def extract_case_record(data: ExtractCaseRecordInput) -> CaseRecord:
    pages = sorted(data.pages, key=lambda p: p.n)
    # A page break ends a section: "Past history" at the foot of page 1 must not run on into
    # page 2's heading. "Next page:" reads as a heading the summary rules do not use.
    text = "\nNext page:\n".join(p.text for p in pages)
    summary = extract_summary(ExtractSummaryInput(summary_text=text, templates=data.templates))
    medicine_lines = sections(text).get("medicines", [])
    rec = CaseRecord(
        patient_name=summary.patient_name,
        age_years=summary.age,
        sex=summary.sex if summary.sex in ("male", "female") else None,
        phone=summary.patient_phone,
        final_diagnosis=summary.diagnosis,
        template_name=summary.template_name,
        allergies=list(summary.allergies) if summary.allergies_recorded else None,
        past_history=[PastCondition(condition=c) for c in summary.conditions],
    )
    if summary.procedure:
        rec.procedures = [
            Procedure(name=summary.procedure, date=parse_date(summary.procedure), side=summary.side)
        ]
    rec.discharge_medicines = [
        _medicine(med, _line_for(med.name, medicine_lines)) for med in summary.medicines
    ]
    rec.advice.other = list(summary.instructions)
    if summary.follow_up:
        rec.follow_up.as_written = summary.follow_up
        rec.follow_up.date = parse_date(summary.follow_up)
        place = summary.follow_up.split(",")[0].strip()
        rec.follow_up.place = place if place and not parse_date(place) else None

    def line(key: str) -> str | None:
        m = _LINE[key].search(text)
        return m.group(1).strip(" .") if m else None

    for field in ("admitted_at", "discharged_at"):
        if when := parse_date(line(field)):
            setattr(rec, field, datetime(when.year, when.month, when.day))
    if treating := line("treating"):
        rec.treating_doctor.name = _PAREN_SPECIALTY.sub("", treating).strip(" ,") or None
        if m := _PAREN_SPECIALTY.search(treating):
            rec.department = m.group(1).strip()
    rec.uhid = line("uhid")
    rec.ip_number = line("ip")
    rec.ward = line("ward")
    rec.bed = line("bed")
    if condition := line("condition"):
        rec.condition_at_discharge_text = condition
        low = condition.lower()
        rec.condition_at_discharge = next(
            (c for c in ("stable", "improved", "unchanged", "referred") if c in low), None
        )
    rec.course_in_hospital = line("course")

    # Where each field came from.
    found = {
        "patient_name": rec.patient_name,
        "age_years": str(rec.age_years) if rec.age_years is not None else None,
        "phone": (rec.phone or "")[-5:] or None,
        "final_diagnosis": rec.final_diagnosis,
        "allergies": ", ".join(rec.allergies or []) or ("allerg" if rec.allergies == [] else None),
        "treating_doctor.name": rec.treating_doctor.name,
        "follow_up": rec.follow_up.as_written,
        "advice": rec.advice.other[0] if rec.advice.other else None,
        "course_in_hospital": rec.course_in_hospital,
        "condition_at_discharge": rec.condition_at_discharge_text,
        "uhid": rec.uhid,
        "ward": f"Ward: {rec.ward}" if rec.ward else None,
        "bed": f"Bed: {rec.bed}" if rec.bed else None,
        "discharged_at": line("discharged_at"),
        "admitted_at": line("admitted_at"),
    }
    for path, needle in found.items():
        if needle and (n := _page_of(pages, needle)) is not None:
            rec.provenance[path] = n
    for i, proc in enumerate(rec.procedures):
        if (n := _page_of(pages, proc.name)) is not None:
            rec.provenance[f"procedures[{i}]"] = n
    for i, cond in enumerate(rec.past_history):
        if (n := _page_of(pages, cond.condition)) is not None:
            rec.provenance[f"past_history[{i}]"] = n
    for i, med in enumerate(rec.discharge_medicines):
        if (n := _page_of(pages, med.name)) is not None:
            rec.provenance[f"discharge_medicines[{i}]"] = n

    unclear = set(missing_required(rec))
    if rec.template_name is None:
        unclear.add("template_name")
    rec.unclear_fields = sorted(unclear)
    return rec


def run(data: ExtractCaseRecordInput) -> CaseRecord:
    return extract_case_record(data)
