"""The nurse discharges: snaps the summary, checks the card, sends it. Remedies, replies and
closing care stay with doctors."""

import uuid
from pathlib import Path

from fastapi.testclient import TestClient
from sqlalchemy import select

from app.core import models as m
from app.core.db import Database
from app.core.events import DISCHARGE_APPROVED
from app.modules.demo.service import seed_id
from tests.support import CONSENT

SAMPLE = (Path(__file__).parents[3] / "seed" / "sample_summary.txt").read_text("utf-8")


def as_nurse(client: TestClient) -> None:
    client.post("/api/v1/auth/logout")
    res = client.post("/api/v1/auth/demo", params={"role": "nurse"})
    assert res.status_code == 200, res.text
    assert res.json()["role"] == "nurse"


def test_the_demo_nurse_can_sign_in(client: TestClient) -> None:
    as_nurse(client)
    me = client.get("/api/v1/auth/me").json()
    assert me["name"] == "Ms. Anita D'Souza"
    assert (me["designation_label"], me["ward"]) == ("Staff nurse", "Ward 3B, Eye and ENT")


def test_a_nurse_discharges_from_the_summary_for_the_consultant(client: TestClient) -> None:
    as_nurse(client)
    card = client.post(
        "/api/v1/discharges/summary",
        content=SAMPLE.encode(),
        headers={"content-type": "text/plain"},
    ).json()["card"] | {"language": "kn"}
    saved = client.post("/api/v1/discharges", json=card).json()
    res = client.post(f"/api/v1/discharges/{saved['id']}/approve", json=CONSENT)
    assert res.status_code == 200, res.text

    db: Database = client.app.state.db  # type: ignore[attr-defined]
    with db.session() as s:
        discharge = s.get(m.Discharge, uuid.UUID(saved["id"]))
        assert discharge is not None
        assert discharge.doctor_id == seed_id("user:dr-priya")  # still the doctor's patient
        event = s.scalars(
            select(m.Event).where(
                m.Event.discharge_id == discharge.id, m.Event.type == DISCHARGE_APPROVED
            )
        ).one()
        assert event.actor_type is m.ActorType.nurse
        assert event.actor_id == seed_id("user:nurse-anita")
        assert event.payload["source"] == "summary"


def test_remedies_replies_and_closing_care_are_doctor_only(client: TestClient) -> None:
    as_nurse(client)
    report = uuid.uuid4()
    discharge = seed_id("discharge:murugan")  # a Ward 3B patient: hers to see, not to close
    for path, body in (
        (f"/api/v1/reports/{report}/remedy", {"minor_ids": ["ms_itching"]}),
        (f"/api/v1/reports/{report}/reply", {"text": "Rest your eye."}),
        (f"/api/v1/discharges/{discharge}/close", None),
    ):
        res = client.post(path, json=body)
        assert res.status_code == 403, (path, res.text)
        assert res.json()["error"]["code"] == "doctor_only"
