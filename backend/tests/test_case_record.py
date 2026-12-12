"""The case record: the schema, the rule reader (demo mode) and the paths edits may touch."""

from pathlib import Path

import pytest

from app.ai.registry import TASKS
from app.ai.tasks.common import TemplateRef
from app.ai.tasks.extract_case_record import record
from app.ai.tasks.extract_case_record.rules import extract_case_record
from app.ai.tasks.extract_case_record.schema import (
    PATIENT_FIELDS,
    CaseRecord,
    ExtractCaseRecordInput,
    PageText,
    is_patient_field,
    joined_text,
)
from app.modules.discharges import service

SAMPLE = service.SAMPLE_SUMMARY.read_text("utf-8")
TEMPLATES = [
    TemplateRef(name="Cataract surgery", condition="cataract"),
    TemplateRef(name="C-section", condition="caesarean section"),
]


def read(*pages: str) -> CaseRecord:
    return extract_case_record(
        ExtractCaseRecordInput(
            pages=[PageText(n=i + 1, text=t) for i, t in enumerate(pages)], templates=TEMPLATES
        )
    )


def test_an_empty_record_validates() -> None:
    rec = CaseRecord.model_validate({})
    assert rec.allergies is None and rec.discharge_medicines == []
    assert rec.discharge_type == "routine" and rec.pallor == "not_recorded"


def test_patient_fields_hold_the_card_and_never_the_staff_only_parts() -> None:
    assert "discharge_medicines" in PATIENT_FIELDS
    assert "personal_history" not in PATIENT_FIELDS
    assert "investigations" not in PATIENT_FIELDS
    assert is_patient_field("discharge_medicines[2].dose")
    assert is_patient_field("follow_up.date")
    assert not is_patient_field("vitals_admission.pulse")
    assert not is_patient_field("mlc") and not is_patient_field("treating_doctor.registration_no")


def test_the_task_is_registered_with_a_prompt() -> None:
    task = TASKS["extract_case_record"]
    assert "P/I/C/C/L/E" in task.prompt and "provenance" in task.prompt


def test_the_sample_summary_as_one_page_gives_the_record_in_demo_mode() -> None:
    rec = read(SAMPLE)
    assert rec.patient_name == "Ramesh Kumar"
    assert rec.age_years == 68 and rec.sex == "male"
    assert rec.final_diagnosis == "Senile mature cataract, right eye"
    assert rec.allergies == ["Sulfa drugs (rash)"]
    assert [m.name for m in rec.discharge_medicines][:1] == ["Moxifloxacin 0.5%"] or any(
        "Metformin" in (m.name or "") for m in rec.discharge_medicines
    )
    metformin = next(m for m in rec.discharge_medicines if "Metformin" in (m.name or ""))
    assert metformin.dose == "500 mg" and metformin.frequency == "twice a day"
    assert metformin.frequency_as_written == "BD" and metformin.timing == "after_food"
    assert metformin.status == "continue" and metformin.form == "tablet"
    assert rec.treating_doctor.name == "Dr. A. Rao" and rec.department == "Ophthalmology"
    assert rec.discharged_at is not None and rec.discharged_at.date().isoformat() == "2026-12-11"
    assert rec.admitted_at is not None and rec.admitted_at.date().isoformat() == "2026-12-10"
    assert rec.follow_up.date is not None and rec.follow_up.date.isoformat() == "2026-12-18"
    assert rec.follow_up.place == "Eye OPD"
    assert rec.uhid == "DEMO-0042" and rec.condition_at_discharge == "stable"
    assert rec.procedures[0].side == "right" and rec.template_name == "Cataract surgery"
    assert {c.condition for c in rec.past_history} >= {"Type 2 diabetes mellitus"}
    assert rec.provenance["patient_name"] == 1
    assert record.missing_required(rec) == []
    assert rec.unclear_fields == []


def test_each_field_keeps_the_page_it_came_from() -> None:
    head, _, tail = SAMPLE.partition("Medicines on discharge:")
    rec = read(head, "Medicines on discharge:" + tail)
    assert rec.provenance["patient_name"] == 1
    assert rec.provenance["final_diagnosis"] == 1
    metformin = next(
        i for i, m in enumerate(rec.discharge_medicines) if "Metformin" in (m.name or "")
    )
    assert rec.provenance[f"discharge_medicines[{metformin}]"] == 2
    assert rec.provenance["follow_up"] == 2


def test_what_the_pages_do_not_say_is_unclear_never_guessed() -> None:
    text = SAMPLE.replace("Allergies: Sulfa drugs (rash)\n", "").replace(
        "3. Tab Metformin 500 mg BD after food (usual medicine, continue)\n", "3. Tab Metformin\n"
    )
    rec = read(text)
    assert rec.allergies is None
    assert "allergies" in rec.unclear_fields
    i = next(i for i, m in enumerate(rec.discharge_medicines) if m.name == "Metformin")
    assert rec.discharge_medicines[i].dose is None
    assert f"discharge_medicines[{i}].dose" in rec.unclear_fields


def test_joined_text_marks_each_page() -> None:
    text = joined_text([PageText(n=1, text="one"), PageText(n=2, text="two")])
    assert text == "--- page 1 ---\none\n\n--- page 2 ---\ntwo"


# ---- paths ---------------------------------------------------------------------------------


def test_paths_follow_the_schema() -> None:
    assert record.parse("discharge_medicines[1].frequency") == [
        "discharge_medicines",
        1,
        "frequency",
    ]
    record.kind_of("discharge_medicines[1].frequency")
    record.kind_of("follow_up.date")
    assert record.is_list("allergies")
    for bad in ("foo.bar", "provenance", "patient_name.x", "allergies[0].name", "[0]", "a..b"):
        with pytest.raises(record.PathError):
            record.kind_of(bad)


def test_changes_apply_and_are_checked() -> None:
    data = read(SAMPLE).model_dump(mode="json")
    data = record.apply(data, "add", "allergies", "Penicillin")
    assert data["allergies"] == ["Sulfa drugs (rash)", "Penicillin"]
    data = record.apply(data, "remove", "allergies", "penicillin")
    assert data["allergies"] == ["Sulfa drugs (rash)"]
    data = record.apply(data, "set", "follow_up.date", "2026-12-20")
    assert data["follow_up"]["date"] == "2026-12-20"
    i = next(i for i, m in enumerate(data["discharge_medicines"]) if "Metformin" in m["name"])
    data = record.apply(data, "set", f"discharge_medicines[{i}].frequency", "once a day")
    assert data["discharge_medicines"][i]["frequency"] == "once a day"
    data = record.apply(data, "remove", "discharge_medicines", "metformin")
    assert not any("Metformin" in m["name"] for m in data["discharge_medicines"])
    empty = record.apply({}, "add", "allergies", "sulfa")
    assert empty["allergies"] == ["sulfa"]
    with pytest.raises(ValueError):
        record.apply(data, "set", "age_years", "not a number")


def test_the_card_view_matches_the_old_summary_reader() -> None:
    from app.ai.tasks.extract_summary.rules import extract_summary
    from app.ai.tasks.extract_summary.schema import ExtractSummaryInput

    old = extract_summary(ExtractSummaryInput(summary_text=SAMPLE, templates=TEMPLATES))
    new = record.to_summary(read(SAMPLE))
    for field in ("patient_name", "age", "patient_phone", "template_name", "side", "allergies"):
        assert getattr(new, field) == getattr(old, field), field
    assert new.diagnosis == old.diagnosis and new.procedure == old.procedure
    assert new.conditions == old.conditions and new.instructions == old.instructions
    assert new.follow_up == old.follow_up and new.allergies_recorded == old.allergies_recorded
    assert [
        (m.name, m.dose, m.frequency, m.duration_days, m.timing, m.usual) for m in new.medicines
    ] == [(m.name, m.dose, m.frequency, m.duration_days, m.timing, m.usual) for m in old.medicines]


def test_sample_file_is_where_the_service_says() -> None:
    assert Path(service.SAMPLE_SUMMARY).exists()
