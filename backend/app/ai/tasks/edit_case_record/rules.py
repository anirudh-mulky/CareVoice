"""Demo mode (no AI key): a few spoken edits by rule; anything else asks to type it."""

import re
from datetime import UTC, date, datetime

from app.ai.tasks.edit_case_record.schema import (
    EditCaseRecordInput,
    EditCaseRecordOutput,
    RecordChange,
)

TYPE_IT = "Type this change instead."


def today() -> date:
    return datetime.now(UTC).date()


MONTHS = {
    m: i
    for i, names in enumerate(
        (
            ("jan", "january"),
            ("feb", "february"),
            ("mar", "march"),
            ("apr", "april"),
            ("may",),
            ("jun", "june"),
            ("jul", "july"),
            ("aug", "august"),
            ("sep", "sept", "september"),
            ("oct", "october"),
            ("nov", "november"),
            ("dec", "december"),
        ),
        start=1,
    )
    for m in names
}

_ALLERGY = re.compile(
    r"\b(?:add (?:an )?allergy(?: to)?|(?:she|he|they|patient) (?:is|are) allergic to"
    r"|allergic to)\s+(.+)",
    re.I,
)
_NO_ALLERGY = re.compile(r"\bno (?:known )?(?:drug )?allerg(?:y|ies)\b", re.I)
_REMOVE_MED = re.compile(
    r"\b(?:remove|delete|drop)(?: the)?(?: medicine| drug| tablet)?\s+(.+)", re.I
)
_BED = re.compile(r"\bbed(?: number| no\.?)?(?: is| to| should be)*\s+(.+)", re.I)
_FOLLOW_UP = re.compile(r"\bfollow[- ]?up(?: visit)?(?: is| on| date)*\s+(?:on\s+)?(.+)", re.I)


_CORRECTION = re.compile(r"\b(?:sorry|i mean|no wait|no no|correction)\b[,.]?", re.I)


def _clean(text: str) -> str:
    """The value as said, keeping only the speaker's last word ("18/12, sorry 19/12")."""
    pieces = [p for p in (_CORRECTION.split(text)) if p.strip(" .!?,;")]
    last = pieces[-1] if pieces else ""
    return re.sub(r"^[\s.!?,;]+|[\s.!?,;]+$", "", last).strip()


def _date(text: str) -> date | None:
    """'18/12', '18/12/2026', '18 December', '18th Dec 2026', 'December 18'."""
    t = text.lower().strip()
    base = today()
    day = month = year = None
    if m := re.match(r"(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2,4}))?", t):
        day, month = int(m.group(1)), int(m.group(2))
        year = int(m.group(3)) if m.group(3) else None
    elif m := re.match(r"(\d{1,2})(?:st|nd|rd|th)?(?: of)? ([a-z]+)(?:,? (\d{4}))?", t):
        day, month = int(m.group(1)), MONTHS.get(m.group(2))
        year = int(m.group(3)) if m.group(3) else None
    elif m := re.match(r"([a-z]+) (\d{1,2})(?:st|nd|rd|th)?(?:,? (\d{4}))?", t):
        month, day = MONTHS.get(m.group(1)), int(m.group(2))
        year = int(m.group(3)) if m.group(3) else None
    if not day or not month:
        return None
    if year is not None and year < 100:
        year += 2000
    try:
        found = date(year or base.year, month, day)
        if year is None and found < base:  # "18 January" said in December is next year
            found = date(base.year + 1, month, day)
    except ValueError:
        return None
    return found


def edit_case_record(data: EditCaseRecordInput) -> EditCaseRecordOutput:
    said = data.transcript.strip()
    if _NO_ALLERGY.search(said):
        return EditCaseRecordOutput(changes=[RecordChange(op="set", path="allergies", value=[])])
    if m := _ALLERGY.search(said):
        what = _clean(m.group(1))
        if what:
            return EditCaseRecordOutput(
                changes=[RecordChange(op="add", path="allergies", value=what)]
            )
    if m := _REMOVE_MED.search(said):
        wanted = _clean(m.group(1)).lower()
        hits = [
            med.name
            for med in data.record.discharge_medicines
            if med.name and (wanted in med.name.lower() or med.name.lower() in wanted)
        ]
        if len(hits) == 1:  # never guess between two medicines with similar names
            return EditCaseRecordOutput(
                changes=[RecordChange(op="remove", path="discharge_medicines", value=hits[0])]
            )
        if hits:
            return EditCaseRecordOutput(
                not_understood=f'"{_clean(m.group(1))}" matches {len(hits)} medicines. '
                "Say the full name."
            )
        return EditCaseRecordOutput(not_understood=f'No medicine called "{_clean(m.group(1))}".')
    if m := _BED.search(said):
        bed = re.sub(r"[^A-Za-z0-9-]", "", _clean(m.group(1)).split(" and ")[0]).upper()[:10]
        if bed:
            return EditCaseRecordOutput(changes=[RecordChange(op="set", path="bed", value=bed)])
    if m := _FOLLOW_UP.search(said):
        when = _date(_clean(m.group(1)))
        if when:
            return EditCaseRecordOutput(
                changes=[RecordChange(op="set", path="follow_up.date", value=when.isoformat())]
            )
    return EditCaseRecordOutput(not_understood=TYPE_IT)


def run(data: EditCaseRecordInput) -> EditCaseRecordOutput:
    return edit_case_record(data)
