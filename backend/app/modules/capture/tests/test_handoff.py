"""Case record -> draft care card, with every existing check still in the way."""

from typing import Any

from fastapi.testclient import TestClient

from app.modules.capture.tests.pdf import text_pdf
from app.modules.capture.tests.test_reading import SAMPLE
from app.modules.capture.tests.test_uploads import add, new_upload
from tests.support import CONSENT


def record_from(client: TestClient, text: str = SAMPLE) -> dict[str, Any]:
    up = new_upload(client)
    add(client, up["id"], text_pdf(text.splitlines()), "application/pdf")
    client.post(f"/api/v1/uploads/{up['id']}/read")
    done = client.get(f"/api/v1/uploads/{up['id']}").json()
    assert done["status"] == "ready", done
    body: dict[str, Any] = client.get(f"/api/v1/case-records/{done['record_id']}").json()
    return body


def to_discharge(client: TestClient, record_id: str) -> Any:
    return client.post(f"/api/v1/case-records/{record_id}/to-discharge")


IGNORE = {"summary_text", "admitted_on", "bed"}  # the record adds these; the summary had none


def test_the_sample_makes_the_same_draft_card_as_the_single_photo_flow(client: TestClient) -> None:
    old = client.post(
        "/api/v1/discharges/summary", content=SAMPLE, headers={"content-type": "text/plain"}
    ).json()
    old_draft = client.post("/api/v1/discharges", json=old["card"] | {"language": "kn"}).json()

    rec = record_from(client)
    client.patch(f"/api/v1/case-records/{rec['id']}", json={"preferred_language": "kn"})
    res = to_discharge(client, rec["id"])
    assert res.status_code == 200, res.text
    new = res.json()
    new_card, old_card = new["discharge"]["card"], old_draft["card"]
    assert {k: v for k, v in new_card.items() if k not in IGNORE} == {
        k: v for k, v in old_card.items() if k not in IGNORE
    }
    assert new_card["admitted_on"] == "2026-12-10"
    assert "Ramesh Kumar" in new_card["summary_text"]
    assert new["discharge"]["unclear_fields"] == old_draft["unclear_fields"]
    assert new["read"]["read_via"] == "case_record"
    # A known patient is named, as in the photo flow, so the doctor sees it is not a new one.
    assert new["read"]["matched_patient"]["id"] == old_draft["patient"]["id"]
    assert new["read"]["notes"][0] == "Made from the case record (1 page)."

    # Asking again returns the same draft; the record is now closed to edits.
    again = to_discharge(client, rec["id"]).json()
    assert again["discharge"]["id"] == new["discharge"]["id"]
    closed = client.patch(f"/api/v1/case-records/{rec['id']}", json={"bed": "12"})
    assert closed.status_code == 409


def test_approval_still_blocks_while_allergies_are_not_recorded(client: TestClient) -> None:
    rec = record_from(client, SAMPLE.replace("Allergies: Sulfa drugs (rash)\n", ""))
    assert rec["record"]["allergies"] is None
    assert "allergies" in rec["required_missing"]
    client.patch(f"/api/v1/case-records/{rec['id']}", json={"preferred_language": "kn"})
    draft = to_discharge(client, rec["id"]).json()["discharge"]
    assert "allergies" in draft["unclear_fields"]
    blocked = client.post(f"/api/v1/discharges/{draft['id']}/approve", json=CONSENT)
    assert blocked.status_code == 422

    fixed = client.patch(
        f"/api/v1/discharges/{draft['id']}", json=draft["card"] | {"allergies": []}
    ).json()
    assert client.post(f"/api/v1/discharges/{fixed['id']}/approve", json=CONSENT).status_code == 200
    # Approval closes the record and the upload, and starts the photo retention clock.
    after = client.get(f"/api/v1/case-records/{rec['id']}").json()
    assert after["status"] == "approved" and after["approved_at"]
    assert after["discharge_id"] == draft["id"]
    assert client.get(f"/api/v1/uploads/{rec['upload_id']}").json()["status"] == "approved"


def test_an_incomplete_record_names_the_fields_to_fill(client: TestClient) -> None:
    rec = record_from(client)
    client.patch(
        f"/api/v1/case-records/{rec['id']}",
        json={"preferred_language": "kn", "final_diagnosis": None},
    )
    res = to_discharge(client, rec["id"])
    assert res.status_code == 422
    assert res.json()["error"]["code"] == "record_incomplete"
    assert res.json()["error"]["details"]["fields"] == ["final_diagnosis"]


def test_a_language_is_needed_and_no_card_after_a_death(client: TestClient) -> None:
    rec = record_from(client)
    res = to_discharge(client, rec["id"])
    assert res.status_code == 422 and res.json()["error"]["code"] == "language_needed"
    client.patch(
        f"/api/v1/case-records/{rec['id']}",
        json={"preferred_language": "kn", "discharge_type": "death"},
    )
    res = to_discharge(client, rec["id"])
    assert res.status_code == 422 and res.json()["error"]["code"] == "no_card"


def test_typed_edits_are_checked_and_marked_typed(client: TestClient) -> None:
    rec = record_from(client)
    out = client.patch(
        f"/api/v1/case-records/{rec['id']}",
        json={"bed": "12", "follow_up": {"place": "Eye OPD, Room 4"}},
    ).json()
    assert out["record"]["bed"] == "12"
    assert out["record"]["follow_up"]["place"] == "Eye OPD, Room 4"
    assert out["record"]["follow_up"]["date"] == "2026-12-18"  # untouched
    assert out["provenance"]["bed"] == "typed"
    assert out["provenance"]["follow_up.place"] == "typed"
    # One cell of a list, by its path: only that cell is marked typed.
    i = next(
        i for i, m in enumerate(out["record"]["discharge_medicines"]) if "Metformin" in m["name"]
    )
    cell = client.patch(
        f"/api/v1/case-records/{rec['id']}", json={f"discharge_medicines[{i}].dose": "2 tab"}
    ).json()
    assert cell["record"]["discharge_medicines"][i]["dose"] == "2 tab"
    assert cell["provenance"][f"discharge_medicines[{i}].dose"] == "typed"
    assert cell["provenance"][f"discharge_medicines[{i}]"] == 1
    bad = client.patch(f"/api/v1/case-records/{rec['id']}", json={"foo": 1})
    assert bad.status_code == 422
    wrong = client.patch(f"/api/v1/case-records/{rec['id']}", json={"age_years": "old"})
    assert wrong.status_code == 422


def test_the_layout_puts_patient_fields_first_and_covers_every_field(client: TestClient) -> None:
    sections = client.get("/api/v1/case-records/layout").json()
    audiences = [s["audience"] for s in sections]
    assert audiences == sorted(audiences, key=lambda a: a != "patient")  # patient, then staff
    assert sections[0]["title"] == "Patient"
    paths = {f["path"] for s in sections for f in s["fields"]}
    for path in ("discharge_medicines", "allergies", "follow_up.date", "investigations"):
        assert path in paths
    meds = next(f for s in sections for f in s["fields"] if f["path"] == "discharge_medicines")
    assert meds["kind"] == "table"
    timing = next(c for c in meds["columns"] if c["path"] == "timing")
    assert timing["options"] == ["before_food", "after_food", "with_food", "bedtime", "none"]
    staff = {f["path"] for s in sections if s["audience"] == "staff" for f in s["fields"]}
    assert "investigations" in staff and "personal_history.smoking" in staff
