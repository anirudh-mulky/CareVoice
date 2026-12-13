"""Spoken edits are only proposed; the doctor applies them; made-up paths never land."""

from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.ai.tasks.edit_case_record.rules import TYPE_IT, edit_case_record
from app.ai.tasks.edit_case_record.schema import EditCaseRecordInput
from app.ai.tasks.extract_case_record.schema import CaseRecord
from app.modules.capture.tests.test_handoff import record_from
from app.modules.capture.tests.test_reading import SAMPLE, vision
from app.providers.base import ProviderError


def say(client: TestClient, record_id: str, transcript: str) -> Any:
    res = client.post(
        f"/api/v1/case-records/{record_id}/voice-edit", json={"transcript": transcript}
    )
    assert res.status_code == 200, res.text
    return res.json()


def test_add_allergy_is_proposed_then_saved_as_dictation(client: TestClient) -> None:
    rec = record_from(client, SAMPLE.replace("Allergies: Sulfa drugs (rash)\n", ""))
    client.patch(f"/api/v1/case-records/{rec['id']}", json={"allergies": []})
    out = say(client, rec["id"], "Add allergy to sulfa")
    assert out["changes"] == [
        {"op": "add", "path": "allergies", "value": "sulfa", "before": [], "after": ["sulfa"]}
    ]
    # Proposing saves nothing.
    assert client.get(f"/api/v1/case-records/{rec['id']}").json()["record"]["allergies"] == []

    res = client.post(
        f"/api/v1/case-records/{rec['id']}/apply",
        json={
            "changes": [
                {"op": c["op"], "path": c["path"], "value": c["value"]} for c in out["changes"]
            ]
        },
    )
    assert res.status_code == 200, res.text
    saved = res.json()
    assert saved["record"]["allergies"] == ["sulfa"]
    assert saved["provenance"]["allergies"] == "dictation"


def test_remove_a_medicine_and_set_the_follow_up_date(client: TestClient) -> None:
    rec = record_from(client)
    names = [m["name"] for m in rec["record"]["discharge_medicines"]]
    metformin = next(n for n in names if "Metformin" in n)
    out = say(client, rec["id"], "Remove medicine metformin.")
    assert out["changes"][0]["op"] == "remove"
    assert metformin not in [m["name"] for m in out["changes"][0]["after"]]
    assert len(out["changes"][0]["after"]) == len(names) - 1

    out = say(client, rec["id"], "Follow-up on 22/12/2026")
    assert out["changes"] == [
        {
            "op": "set",
            "path": "follow_up.date",
            "value": "2026-12-22",
            "before": "2026-12-18",
            "after": "2026-12-22",
        }
    ]


def test_anything_else_asks_to_type_it(client: TestClient) -> None:
    rec = record_from(client)
    out = say(client, rec["id"], "Make him feel better soon")
    assert out == {"changes": [], "not_understood": TYPE_IT, "dropped": []}
    unknown = say(client, rec["id"], "remove medicine unobtainium")
    assert unknown["changes"] == [] and "unobtainium" in unknown["not_understood"]


class Proposer:
    """A model that proposes one real change and one made-up path."""

    name = "fake"

    async def read_document(self, data: bytes, mime_type: str) -> str:
        raise ProviderError("not used")

    async def json(self, task: str, prompt: str, schema: Any) -> Any:
        assert task == "edit_case_record"
        return schema.model_validate(
            {
                "changes": [
                    {"op": "set", "path": "foo.bar", "value": 1},
                    {"op": "set", "path": "bed", "value": "14"},
                    {"op": "set", "path": "age_years", "value": "very old"},
                ]
            }
        )


class SameBed(Proposer):
    """A model that re-sets a field to the value it already has, next to a real change."""

    async def json(self, task: str, prompt: str, schema: Any) -> Any:
        return schema.model_validate(
            {
                "changes": [
                    {"op": "set", "path": "bed", "value": self.bed},
                    {"op": "add", "path": "allergies", "value": "latex"},
                ]
            }
        )

    def __init__(self, bed: Any) -> None:
        self.bed = bed


def test_a_change_to_the_same_value_is_not_shown(client: TestClient) -> None:
    rec = record_from(client)
    client.patch(f"/api/v1/case-records/{rec['id']}", json={"bed": "12"})
    with vision(client, SameBed("12")):  # type: ignore[arg-type]
        out = say(client, rec["id"], "add allergy to latex")
    assert [c["path"] for c in out["changes"]] == ["allergies"]


def test_made_up_paths_and_bad_values_are_dropped(client: TestClient) -> None:
    rec = record_from(client)
    with vision(client, Proposer()):  # type: ignore[arg-type]
        out = say(client, rec["id"], "bed fourteen")
    assert [c["path"] for c in out["changes"]] == ["bed"]
    assert out["changes"][0]["after"] == "14"
    assert out["dropped"] == ["foo.bar", "age_years"]
    bad = client.post(
        f"/api/v1/case-records/{rec['id']}/apply",
        json={"changes": [{"op": "set", "path": "foo.bar", "value": 1}]},
    )
    assert bad.status_code == 422


@pytest.mark.parametrize(
    ("said", "path", "value"),
    [
        ("Patient is allergic to penicillin", "allergies", "penicillin"),
        ("No known allergies", "allergies", []),
        ("follow up on 18 December 2026", "follow_up.date", "2026-12-18"),
        ("follow-up on December 18th, 2026", "follow_up.date", "2026-12-18"),
        # The speaker's correction wins.
        ("follow up on 18/12/2026, sorry 19/12/2026", "follow_up.date", "2026-12-19"),
        ("allergic to penicillin, I mean amoxicillin", "allergies", "amoxicillin"),
        ("change the bed to 14, sorry 15", "bed", "15"),
        ("bed number 12B", "bed", "12B"),
    ],
)
def test_demo_rules(said: str, path: str, value: Any) -> None:
    out = edit_case_record(EditCaseRecordInput(record=CaseRecord(), transcript=said))
    assert [(c.path, c.value) for c in out.changes] == [(path, value)]


def test_a_medicine_name_that_fits_two_is_not_guessed() -> None:
    record = CaseRecord.model_validate(
        {
            "discharge_medicines": [
                {"name": "INSULIN GLARGINE"},
                {"name": "INSULIN ASPART"},
                {"name": "METFORMIN"},
            ]
        }
    )
    two = edit_case_record(EditCaseRecordInput(record=record, transcript="Remove medicine insulin"))
    assert two.changes == [] and "matches 2 medicines" in (two.not_understood or "")
    one = edit_case_record(
        EditCaseRecordInput(record=record, transcript="Remove medicine insulin aspart")
    )
    assert [(c.op, c.value) for c in one.changes] == [("remove", "INSULIN ASPART")]
