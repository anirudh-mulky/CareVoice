"""How the record screen shows the case record: sections in order, Patient fields first.

Built from the CaseRecord schema itself, so a new field shows up without a frontend change.
"""

import datetime as dt
import types
from typing import Any, Literal, Union, get_args, get_origin

from pydantic import BaseModel

from app.ai.tasks.extract_case_record.schema import GROUPS, is_patient_field

Kind = Literal["text", "longtext", "number", "date", "datetime", "bool", "choice", "list", "table"]

LONG = {
    "address",
    "history_of_present_illness",
    "family_history",
    "obstetric_menstrual_history",
    "other_findings",
    "cvs",
    "rs",
    "pa",
    "cns",
    "local_examination",
    "other_systems",
    "course_in_hospital",
    "condition_at_discharge_text",
    "impression",
    "findings",
    "taper",
}

LABELS = {
    "uhid": "UHID",
    "ip_number": "IP number",
    "mlc": "Medico-legal case",
    "abha_number": "ABHA number",
    "dob": "Date of birth",
    "age_years": "Age (years)",
    "cvs": "CVS",
    "rs": "RS (respiratory)",
    "pa": "P/A (per abdomen)",
    "cns": "CNS",
    "icd10": "ICD-10",
    "spo2": "SpO2 (%)",
    "grbs": "GRBS (mg/dL)",
    "bp": "BP",
    "rr": "Resp. rate",
    "pulse": "Pulse",
    "temp_f": "Temp (°F)",
    "route_site": "Route / site",
    "frequency_as_written": "As written",
    "duration_days": "Days",
    "hpr_id": "HPR ID",
    "red_flags": "When to come back",
    "discharge_medicines": "Discharge medicines",
    "wound_or_local_care": "Wound or local care",
    "tests_before": "Tests before the visit",
    "as_written": "As written",
    "changes_care_at_home": "Changes care at home",
    "pedal_edema": "Pedal oedema",
    "template_name": "Care plan template",
    "preferred_language": "Card language",
}

# The order the patient's card follows; staff-only groups come after.
PATIENT_ORDER = [
    "Identity",
    "Diagnosis",
    "History",
    "Medicines",
    "AdviceGroup",
    "RedFlags",
    "Course",
    "TreatingTeam",
    "Episode",
    "Contacts",
]
TITLES = {
    "Episode": "Hospital and episode",
    "Identity": "Patient",
    "TreatingTeam": "Treating team",
    "History": "History and allergies",
    "GeneralExam": "General examination",
    "VitalsGroup": "Vitals",
    "SystemicExam": "Systemic and local examination",
    "Investigations": "Investigations",
    "Diagnosis": "Diagnosis and procedures",
    "Course": "Course and condition at discharge",
    "Medicines": "Discharge medicines",
    "AdviceGroup": "Advice and follow-up",
    "RedFlags": "When to come back",
    "Contacts": "Contacts and sign-off",
}


def label(key: str) -> str:
    return LABELS.get(key) or key.replace("_", " ").capitalize()


def _unwrap(annotation: Any) -> Any:
    origin = get_origin(annotation)
    if origin in (Union, types.UnionType):
        args = [a for a in get_args(annotation) if a is not type(None)]
        return _unwrap(args[0]) if len(args) == 1 else annotation
    return annotation


def _field(path: str, key: str, annotation: Any) -> dict[str, Any] | None:
    t = _unwrap(annotation)
    origin = get_origin(t)
    spec: dict[str, Any] = {"path": path, "label": label(key)}
    if origin is Literal:
        spec |= {"kind": "choice", "options": [str(a) for a in get_args(t)]}
    elif origin in (Union, types.UnionType):
        spec["kind"] = "text"  # e.g. 7 or "until_review"
    elif t is bool:
        spec["kind"] = "bool"
    elif t in (int, float):
        spec["kind"] = "number"
    elif t is dt.datetime:
        spec["kind"] = "datetime"
    elif t is dt.date:
        spec["kind"] = "date"
    elif t is str:
        spec["kind"] = "longtext" if key in LONG else "text"
    elif origin is list:
        (item,) = get_args(t)
        if isinstance(item, type) and issubclass(item, BaseModel):
            columns = [
                c
                for k, f in item.model_fields.items()
                if (c := _field(k, k, f.annotation)) and c["kind"] not in ("table", "list")
            ]
            spec |= {"kind": "table", "columns": columns}
        else:
            spec["kind"] = "list"
    else:
        return None
    return spec


def _fields(model: type[BaseModel], prefix: str = "") -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    for key, f in model.model_fields.items():
        path = f"{prefix}{key}"
        t = _unwrap(f.annotation)
        if isinstance(t, type) and issubclass(t, BaseModel):
            for sub in _fields(t, f"{path}."):
                if not prefix:
                    sub["label"] = f"{label(key)}: {sub['label'].lower()}"
                out.append(sub)
        elif spec := _field(path, key, f.annotation):
            out.append(spec)
    return out


def layout() -> list[dict[str, Any]]:
    """[{title, audience: patient|staff, fields: [...]}]: Patient sections first."""
    patient: dict[str, dict[str, Any]] = {}
    staff: list[dict[str, Any]] = []
    for group in GROUPS:
        name = group.__name__
        fields = _fields(group)
        mine = [f for f in fields if is_patient_field(f["path"])]
        rest = [f for f in fields if not is_patient_field(f["path"])]
        title = TITLES.get(name, name)
        if mine:
            patient[name] = {"title": title, "audience": "patient", "fields": mine}
        if rest:
            staff.append({"title": title, "audience": "staff", "fields": rest})
    ordered = [patient[n] for n in PATIENT_ORDER if n in patient]
    ordered += [s for n, s in patient.items() if n not in PATIENT_ORDER]
    return ordered + staff
