"""Working with a case record: field paths, the fields approval needs, and the card's view.

Paths look like "patient_name", "treating_doctor.name", "discharge_medicines[1].frequency".
A path is valid only if the CaseRecord schema has it, so a voice edit or a typed edit can
never write a field that does not exist.
"""

import re
import types
from typing import Any, Literal, Union, get_args, get_origin

from pydantic import BaseModel

from app.ai.tasks.extract_case_record.schema import CaseRecord, Medicine
from app.ai.tasks.extract_summary.check import unfound
from app.ai.tasks.extract_summary.schema import DischargeSummary, SummaryMedicine

_TOKEN = re.compile(r"([A-Za-z_][A-Za-z0-9_]*)|\[(\d+)\]|\.")
Op = Literal["set", "add", "remove"]


class PathError(ValueError):
    pass


def parse(path: str) -> list[str | int]:
    """ "a.b[2].c" -> ["a", "b", 2, "c"]. Raises PathError on anything else."""
    tokens: list[str | int] = []
    pos = 0
    expect_name = True
    while pos < len(path):
        m = _TOKEN.match(path, pos)
        if not m:
            raise PathError(f"bad path {path!r}")
        if m.group(1) is not None:
            if not expect_name:
                raise PathError(f"bad path {path!r}")
            tokens.append(m.group(1))
            expect_name = False
        elif m.group(2) is not None:
            if expect_name:
                raise PathError(f"bad path {path!r}")
            tokens.append(int(m.group(2)))
        else:
            if expect_name:
                raise PathError(f"bad path {path!r}")
            expect_name = True
        pos = m.end()
    if not tokens or expect_name or not isinstance(tokens[0], str):
        raise PathError(f"bad path {path!r}")
    return tokens


def _unwrap(annotation: Any) -> Any:
    """Drop "| None" from an annotation."""
    origin = get_origin(annotation)
    if origin in (Union, types.UnionType):
        args = [a for a in get_args(annotation) if a is not type(None)]
        return _unwrap(args[0]) if len(args) == 1 else annotation
    return annotation


def kind_of(path: str) -> Any:
    """The schema type at this path. Raises PathError if the record has no such field."""
    current: Any = CaseRecord
    for token in parse(path):
        current = _unwrap(current)
        if isinstance(token, int):
            if get_origin(current) is not list:
                raise PathError(f"{path!r}: not a list")
            current = get_args(current)[0]
            continue
        if not (isinstance(current, type) and issubclass(current, BaseModel)):
            raise PathError(f"{path!r}: no field {token!r}")
        if token in ("unclear_fields", "provenance") or token not in current.model_fields:
            raise PathError(f"{path!r}: no field {token!r}")
        current = current.model_fields[token].annotation
    return _unwrap(current)


def is_list(path: str) -> bool:
    return get_origin(kind_of(path)) is list


def get(data: dict[str, Any], path: str) -> Any:
    current: Any = data
    for token in parse(path):
        try:
            current = current[token]
        except (KeyError, IndexError, TypeError):
            return None
    return current


def _parent(data: dict[str, Any], path: str) -> tuple[Any, str | int]:
    tokens = parse(path)
    current: Any = data
    for token in tokens[:-1]:
        nxt = current[token] if not isinstance(token, int) else current[token]
        if nxt is None and isinstance(token, str):
            nxt = current[token] = {}
        current = nxt
    return current, tokens[-1]


def apply(data: dict[str, Any], op: Op, path: str, value: Any = None) -> dict[str, Any]:
    """One change on a copy of the record data, checked against the schema.

    set: replace the value. add: append to a list (or set an empty field). remove: delete a
    list item (path ends in [i]), or remove a matching item from a list (value names it), or
    clear a field."""
    kind_of(path)  # raises for a path the record does not have
    out = CaseRecord.model_validate(data).model_dump(mode="json")
    try:
        parent, key = _parent(out, path)
        current = parent[key]
    except (KeyError, IndexError, TypeError) as exc:
        raise PathError(f"{path!r}: not in this record") from exc
    if op == "set":
        parent[key] = value
    elif op == "add":
        if isinstance(current, list):
            current.append(value)
        elif current in (None, ""):
            # allergies is None until recorded: "add allergy X" records it.
            parent[key] = [value] if is_list(path) else value
        else:
            raise PathError(f"{path!r}: already has a value; use set")
    elif op == "remove":
        if isinstance(key, int):
            del parent[key]
        elif isinstance(current, list) and value is not None:
            wanted = _norm(value)
            keep = [item for item in current if not _matches(item, wanted)]
            if len(keep) == len(current):
                raise PathError(f"{path!r}: nothing matches {value!r}")
            parent[key] = keep
        else:
            parent[key] = [] if isinstance(current, list) else None
    else:  # pragma: no cover - Literal guards this
        raise PathError(f"unknown op {op!r}")
    return CaseRecord.model_validate(out).model_dump(mode="json")


def _norm(value: Any) -> str:
    if isinstance(value, dict):
        value = value.get("name") or value.get("condition") or value.get("sign") or ""
    return " ".join(re.findall(r"[a-z0-9]+", str(value).lower()))


def _matches(item: Any, wanted: str) -> bool:
    got = _norm(item)
    return bool(wanted) and (got == wanted or got.startswith(wanted + " "))


# ---- what approval needs ------------------------------------------------------------------


def missing_required(rec: CaseRecord) -> list[str]:
    """Required paths that are still empty. These match the app's patient-safety checks."""
    out: list[str] = []
    if not (rec.patient_name or "").strip():
        out.append("patient_name")
    if rec.age_years is None and rec.dob is None:
        out.append("age_years")
    if not (rec.treating_doctor.name or "").strip():
        out.append("treating_doctor.name")
    if not (rec.final_diagnosis or "").strip():
        out.append("final_diagnosis")
    if rec.allergies is None:
        out.append("allergies")
    if rec.discharged_at is None:
        out.append("discharged_at")
    for i, med in enumerate(rec.discharge_medicines):
        if med.status == "stop":
            continue
        if not (med.dose or "").strip():
            out.append(f"discharge_medicines[{i}].dose")
        if not (med.frequency or "").strip():
            out.append(f"discharge_medicines[{i}].frequency")
    if rec.follow_up.date is None and not (rec.follow_up.as_written or "").strip():
        out.append("follow_up.date")
    return out


def under(path: str, prefix: str) -> bool:
    """True if path is prefix or sits below it ("a.b[0]" is under "a.b")."""
    return path == prefix or path.startswith(prefix + ".") or path.startswith(prefix + "[")


# ---- the old summary view, so the care card is built exactly as before --------------------

_TIMING_WORDS = {
    "before_food": "before food",
    "after_food": "after food",
    "with_food": "with food",
    "bedtime": "at bedtime",
}


def _timing_text(med: Medicine) -> str | None:
    if med.timing and med.timing in _TIMING_WORDS:
        return _TIMING_WORDS[med.timing]
    site = (med.route_site or "").strip()
    if not site or site.lower() == "oral":
        return None
    return f"in {site}" if "eye" in site.lower() and not site.lower().startswith("in ") else site


def summary_medicine(med: Medicine) -> SummaryMedicine:
    days = med.duration_days if isinstance(med.duration_days, int) else None
    return SummaryMedicine(
        name=(med.name or "").strip() or "Unnamed medicine",
        dose=med.dose,
        frequency=med.frequency,
        duration_days=days if days is None or 0 <= days <= 365 else None,
        timing=_timing_text(med),
        usual=med.status == "continue",
    )


def follow_up_text(rec: CaseRecord) -> str | None:
    fu = rec.follow_up
    if (fu.as_written or "").strip():
        return fu.as_written
    parts = [fu.place or "", f"on {fu.date:%d/%m/%Y}" if fu.date else "", fu.doctor or ""]
    text = ", ".join(p for p in parts if p)
    return text or None


def to_summary(rec: CaseRecord) -> DischargeSummary:
    """The Patient fields in the shape the care card builder reads."""
    side = next((p.side for p in rec.procedures if p.side), None)
    advice = rec.advice
    instructions = [*advice.diet, *advice.activity, *advice.wound_or_local_care, *advice.other]
    for flag in rec.red_flags:
        if flag.sign:
            what = (flag.action or "come to the hospital").strip().rstrip(".")
            instructions.append(f"If you notice {flag.sign.strip().rstrip('.')}: {what}.")
    for med in rec.discharge_medicines:
        if med.status == "stop" and med.name:
            instructions.append(f"Stop taking {med.name.strip()}.")
    procedure = "; ".join(p.name for p in rec.procedures if p.name) or None
    return DischargeSummary(
        patient_name=rec.patient_name,
        age=rec.age_years,
        sex=rec.sex,
        patient_phone=rec.phone,
        diagnosis=rec.final_diagnosis,
        procedure=procedure,
        template_name=rec.template_name,
        side=side,
        allergies_recorded=rec.allergies is not None,
        allergies=list(rec.allergies or []),
        conditions=[
            c.condition for c in rec.past_history if c.condition and c.changes_care_at_home
        ],
        medicines=[summary_medicine(m) for m in rec.discharge_medicines if m.status != "stop"],
        instructions=instructions,
        follow_up=follow_up_text(rec),
    )


def unbacked(rec: CaseRecord, text: str) -> list[tuple[int, str]]:
    """(medicine index, what) for each discharge medicine the page text does not back up."""
    view = DischargeSummary(medicines=[summary_medicine(m) for m in rec.discharge_medicines])
    return unfound(view, text)
