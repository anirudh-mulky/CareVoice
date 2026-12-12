"""Rule reading of a printed discharge summary (demo mode, and the fallback when the LLM fails).

Summaries in Indian hospitals are mostly a template with headings ("Diagnosis:", "Allergies:",
"Medicines on discharge:"), so the rule engine reads them heading by heading. Anything it
cannot place is left out and flagged, never guessed: the nurse or doctor checks the card.
"""

import re

from app.ai.tasks.extract_summary.schema import (
    DischargeSummary,
    ExtractSummaryInput,
    SummaryMedicine,
)
from app.rules.lexicon import get_lexicon
from app.rules.medicines import parse, to_second_person
from app.rules.text import normalise

# Heading -> field. Longer headings first so "discharge medicines" wins over "medicines".
HEADINGS: dict[str, list[str]] = {
    "name": ["patient name", "name of patient", "name"],
    "age_sex": ["age / sex", "age/sex", "age sex", "age", "sex", "gender"],
    "phone": [
        "mobile number",
        "mobile no",
        "phone number",
        "phone no",
        "contact no",
        "mobile",
        "phone",
        "contact",
    ],
    "diagnosis": ["final diagnosis", "discharge diagnosis", "provisional diagnosis", "diagnosis"],
    "procedure": [
        "operative procedure",
        "procedure done",
        "procedures",
        "procedure",
        "surgery done",
        "surgery",
        "operation",
    ],
    "allergies": [
        "known allergies",
        "drug allergies",
        "drug allergy",
        "allergic to",
        "allergies",
        "allergy",
    ],
    "conditions": [
        "past medical history",
        "past history",
        "medical history",
        "comorbidities",
        "co morbidities",
        "known case of",
        "history",
    ],
    "medicines": [
        "medicines on discharge",
        "medications on discharge",
        "discharge medicines",
        "discharge medications",
        "treatment on discharge",
        "discharge medication",
        "medications",
        "medicines",
        "medication",
        "rx",
    ],
    "advice": [
        "advice on discharge",
        "instructions",
        "care at home",
        "wound care",
        "eye care",
        "advice",
        "diet",
        "activity",
    ],
    "follow_up": ["next review", "follow up", "followup", "review on", "review", "next visit"],
}
_HEADING_ALIASES = sorted(
    ((alias, field) for field, aliases in HEADINGS.items() for alias in aliases),
    key=lambda pair: -len(pair[0]),
)
# Any "Label:" at the start of a line is a heading, so an unknown section ("Course in
# hospital:", "Investigations:") ends the one before it instead of leaking into it.
_ANY_HEADING = re.compile(r"^\s*([A-Za-z][A-Za-z0-9 /&'().-]{1,45}?)\s*[:\-–]\s*(.*)$")
_OTHER_LINE = re.compile(
    r"^\s*(?:in case of emergency|emergency|signature|signed|consultant|dr\.\s)", re.I
)
_NONE = re.compile(
    r"^(nil|none|no|na|n/a|not known|not significant|nkda|nkma|"
    r"no known( drug| medicine)? allerg\w*.*|no allerg\w*.*|no drug allerg\w*.*)\.?$"
)
_BULLET = re.compile(r"^\s*(?:\d{1,2}[.)]|[-•*·]|[a-z][.)])\s*")
_MED_PREFIX = re.compile(
    r"^(?:tab|tabs|tablet|cap|caps|capsule|inj|syp|syr|syrup|oint|e/d|eye drops?|e\.d\.|"
    r"gtt|drops?)\b\.?\s*",
    re.I,
)
_TIMING = re.compile(
    r"\b(after food|before food|after meals?|before meals?|with food|empty stomach|"
    r"in (?:the )?(?:right|left|both|operated) eyes?|at bedtime)\b",
    re.I,
)
_USUAL = re.compile(r"\b(usual|continue|continued|previous|home medicine|already taking)\b", re.I)
_PAREN = re.compile(r"\([^)]*\)")
_PATTERN_DOSING = {
    "1-0-1": "twice a day",
    "1-1-1": "three times a day",
    "1-1-1-1": "four times a day",
    "1-0-0": "once a day in the morning",
    "0-0-1": "at night",
    "0-1-0": "once a day",
    "1-1-0": "twice a day",
    "0-1-1": "twice a day",
}
_CODES = {
    r"\bbd\b|\bbid\b": "twice a day",
    r"\btds\b|\btid\b": "three times a day",
    r"\bqid\b": "four times a day",
    r"\bod\b": "once a day",
    r"\bhs\b": "at night",
    r"\bsos\b": "when needed",
}
_TIMES = re.compile(r"\bx\s*(\d+)\s*(days?|weeks?|months?|d|wk|wks)\b", re.I)
_SIDES = {
    "right": re.compile(r"\b(right|rt|re|od)\b(?:\s*eye)?", re.I),
    "left": re.compile(r"\b(left|lt|le|os)\b(?:\s*eye)?", re.I),
    "both": re.compile(r"\b(both|be|ou|bilateral)\b(?:\s*eyes?)?", re.I),
}
_TITLE = re.compile(r"^(?:mr|mrs|ms|miss|smt|shri|sri|master|baby|dr)\.?\s+", re.I)


def _heading(label: str) -> str | None:
    """The field a heading label belongs to, or "other" for a heading we do not use."""
    norm = normalise(label).replace(".", "").strip()
    for alias, field in _HEADING_ALIASES:
        if norm == alias or norm.startswith(alias + " "):
            return field
    return "other"


def _cells(line: str) -> list[str]:
    """One printed row can hold several "Key: value" cells ("Name: X    Age/Sex: 68/M")."""
    return [c for c in re.split(r"\t+|\s{3,}|\s\|\s", line) if c.strip()]


def sections(text: str) -> dict[str, list[str]]:
    """Heading -> its lines (the value on the heading line first, then the lines below)."""
    out: dict[str, list[str]] = {}
    current = "preamble"
    for raw in text.splitlines():
        if not raw.strip():
            continue
        for cell in _cells(raw):
            if _OTHER_LINE.match(cell):
                current = "other"  # "In case of emergency call ...", signatures
                continue
            match = _ANY_HEADING.match(cell)
            field = _heading(match.group(1)) if match else None
            if match and field and not _BULLET.match(cell):
                current = field
                value = match.group(2).strip()
                out.setdefault(current, [])
                if value:
                    out[current].append(value)
            else:
                out.setdefault(current, []).append(cell.strip())
    return out


def _split_list(lines: list[str]) -> list[str]:
    items: list[str] = []
    for line in lines:
        for part in re.split(r"[;,]|\band\b", _BULLET.sub("", line)):
            part = part.strip(" .")
            if part and not _NONE.match(normalise(part)):
                items.append(part)
    return items


def _is_none(lines: list[str]) -> bool:
    return bool(lines) and all(_NONE.match(normalise(_BULLET.sub("", ln))) for ln in lines)


def _medicine(line: str) -> SummaryMedicine | None:
    text = _BULLET.sub("", line).strip()
    if not text:
        return None
    usual = bool(_USUAL.search(text))
    timing = _TIMING.search(text)
    work = _PAREN.sub(" ", text)
    work = _TIMING.sub(" ", work)
    work = _MED_PREFIX.sub("", work.strip())
    for pattern, words in _PATTERN_DOSING.items():
        work = re.sub(rf"(?<![\d-]){re.escape(pattern)}(?![\d-])", words, work)
    for code, words in _CODES.items():
        work = re.sub(code, words, work, flags=re.I)
    work = _TIMES.sub(
        lambda m: (
            f"for {m.group(1)} "
            + {"d": "days", "wk": "weeks", "wks": "weeks"}.get(m.group(2).lower(), m.group(2))
        ),
        work,
    )
    work = _USUAL.sub(" ", work)
    work = re.sub(r"\s+", " ", work).strip(" ,.-")
    parsed = parse(work)
    if parsed is None:
        # No dose found: keep the name so the card shows the line and flags it.
        name = re.split(r"\d", work, maxsplit=1)[0].strip(" ,.-") or work
        return SummaryMedicine(name=name[:80], usual=usual)
    return SummaryMedicine(
        name=str(parsed["name"]),
        dose=str(parsed["dose"]) or None,
        frequency=str(parsed["frequency"]) or None,
        duration_days=parsed["duration_days"],
        timing=timing.group(0).lower() if timing else None,
        usual=usual,
    )


def _template(text: str, data: ExtractSummaryInput) -> str | None:
    en = get_lexicon().pack("en")
    alias_table: dict[str, list[str]] = en.data.get("template_aliases", {}) or {}
    work = f" {normalise(text)} "
    found = []
    for tpl in data.templates:
        for alias in [tpl.name, tpl.condition, *alias_table.get(tpl.condition, [])]:
            if re.search(rf"(?<!\w){re.escape(normalise(alias))}(?!\w)", work):
                found.append(tpl.name)
                break
    return found[0] if len(found) == 1 else None


def _side(text: str) -> str | None:
    hits = [side for side, pattern in _SIDES.items() if pattern.search(text)]
    if "both" in hits or {"right", "left"} <= set(hits):
        return "both"
    return hits[0] if hits else None


def _phone(text: str) -> str | None:
    digits = re.sub(r"\D", "", text)
    if len(digits) >= 10 and digits[-10] in "6789":
        return f"+91{digits[-10:]}"
    return None


def extract_summary(data: ExtractSummaryInput) -> DischargeSummary:
    parts = sections(data.summary_text)
    out = DischargeSummary()

    if name := " ".join(parts.get("name", [])[:1]).strip():
        out.patient_name = _TITLE.sub("", name).strip(" .").title()[:200] or None
    age_sex = " ".join(parts.get("age_sex", []))
    if m := re.search(r"\b(\d{1,3})\s*(?:y|yr|yrs|years?)?\b", age_sex, re.I):
        age = int(m.group(1))
        out.age = age if 0 < age <= 120 else None
    if m := re.search(r"\b(male|female|m|f)\b", age_sex, re.I):
        out.sex = "female" if m.group(1).lower().startswith("f") else "male"
    out.patient_phone = _phone(" ".join(parts.get("phone", [])[:1]))

    out.diagnosis = "; ".join(parts.get("diagnosis", [])).strip() or None
    out.procedure = "; ".join(parts.get("procedure", [])).strip() or None
    clinical = f"{out.diagnosis or ''} {out.procedure or ''}"
    out.template_name = _template(clinical, data)
    side = _side(clinical)
    out.side = side if side in ("right", "left", "both") else None  # type: ignore[assignment]

    allergy_lines = parts.get("allergies")
    if allergy_lines is not None:
        out.allergies_recorded = True
        out.allergies = [] if _is_none(allergy_lines) else _split_list(allergy_lines)
    out.conditions = (
        [] if _is_none(parts.get("conditions", [])) else (_split_list(parts.get("conditions", [])))
    )

    for line in parts.get("medicines", []):
        if med := _medicine(line):
            out.medicines.append(med)
    out.instructions = [
        to_second_person(_BULLET.sub("", line).strip())
        for line in parts.get("advice", [])
        if _BULLET.sub("", line).strip()
    ]
    out.follow_up = "; ".join(parts.get("follow_up", [])).strip() or None

    for field in ("patient_name", "age", "diagnosis", "template_name"):
        if getattr(out, field) is None:
            out.unclear_fields.append(field)
    if not out.allergies_recorded:
        out.unclear_fields.append("allergies")
    for i, med in enumerate(out.medicines):
        if not med.dose or not med.frequency:
            out.unclear_fields.append(f"medicines[{i}]")
    return out


def run(data: ExtractSummaryInput) -> DischargeSummary:
    return extract_summary(data)
