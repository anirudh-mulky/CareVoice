"""A draft that is not wanted can be deleted; a sent discharge cannot. Nothing leaves the DB."""

import uuid

from fastapi.testclient import TestClient
from sqlalchemy import select

from app.core import models as m
from app.core.db import Database
from app.core.events import DRAFT_DISCARDED
from app.modules.capture.tests.test_handoff import record_from, to_discharge
from tests.support import CONSENT

RAMESH = "Ramesh, 68, cataract right eye, standard template, language Kannada."


def db_of(client: TestClient) -> Database:
    database: Database = client.app.state.db  # type: ignore[attr-defined]
    return database


def draft(client: TestClient) -> str:
    card = client.post("/api/v1/discharges/extract", json={"transcript": RAMESH}).json()["card"]
    made = client.post("/api/v1/discharges", json=card)
    assert made.status_code == 201, made.text
    discharge_id: str = made.json()["id"]
    return discharge_id


def test_a_draft_is_deleted_from_every_list_but_kept_in_the_database(
    client: TestClient,
) -> None:
    discharge_id = draft(client)
    assert discharge_id in [d["id"] for d in client.get("/api/v1/discharges").json()]

    assert client.delete(f"/api/v1/discharges/{discharge_id}").status_code == 204
    assert discharge_id not in [d["id"] for d in client.get("/api/v1/discharges").json()]
    drafts = client.get("/api/v1/discharges", params={"status": "draft"}).json()
    assert discharge_id not in [d["id"] for d in drafts]
    # It cannot be opened, edited, approved or deleted again.
    assert client.get(f"/api/v1/discharges/{discharge_id}").status_code == 404
    card = client.post("/api/v1/discharges/extract", json={"transcript": RAMESH}).json()["card"]
    assert client.patch(f"/api/v1/discharges/{discharge_id}", json=card).status_code == 404
    approve = client.post(f"/api/v1/discharges/{discharge_id}/approve", json=CONSENT)
    assert approve.status_code == 404
    assert client.delete(f"/api/v1/discharges/{discharge_id}").status_code == 404
    with db_of(client).session() as s:
        kept = s.get(m.Discharge, uuid.UUID(discharge_id))
        assert kept is not None and kept.removed_at is not None
        events = s.scalars(
            select(m.Event).where(m.Event.type == DRAFT_DISCARDED, m.Event.discharge_id == kept.id)
        ).all()
        assert len(events) == 1


def test_a_sent_discharge_cannot_be_deleted(client: TestClient) -> None:
    discharge_id = draft(client)
    approved = client.post(f"/api/v1/discharges/{discharge_id}/approve", json=CONSENT)
    assert approved.status_code == 200, approved.text
    res = client.delete(f"/api/v1/discharges/{discharge_id}")
    assert res.status_code == 409 and res.json()["error"]["code"] == "not_draft"
    assert client.get(f"/api/v1/discharges/{discharge_id}").status_code == 200


def test_the_case_record_behind_a_deleted_draft_can_be_handed_off_again(
    client: TestClient,
) -> None:
    rec = record_from(client)
    client.patch(f"/api/v1/case-records/{rec['id']}", json={"preferred_language": "kn"})
    first = to_discharge(client, rec["id"])
    assert first.status_code == 200, first.text
    discharge_id = first.json()["discharge"]["id"]
    # While the draft exists, the record is closed for edits.
    assert client.patch(f"/api/v1/case-records/{rec['id']}", json={"bed": "9"}).status_code == 409

    assert client.delete(f"/api/v1/discharges/{discharge_id}").status_code == 204
    assert client.get(f"/api/v1/case-records/{rec['id']}").json()["discharge_id"] is None
    assert client.patch(f"/api/v1/case-records/{rec['id']}", json={"bed": "9"}).status_code == 200
    again = to_discharge(client, rec["id"])
    assert again.status_code == 200 and again.json()["discharge"]["id"] != discharge_id
