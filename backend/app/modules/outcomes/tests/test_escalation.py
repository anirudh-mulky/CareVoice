"""Alerts nobody opens are escalated: other doctors after 30 min, the ward after 60."""

from datetime import UTC, datetime, timedelta

from fastapi.testclient import TestClient

from app.core.events import ALERT_ESCALATED
from app.core.models import Event
from app.modules.demo.service import seed_id
from app.modules.outcomes.escalation import escalate_due


def run(client: TestClient, minutes_later: int) -> int:
    app = client.app
    with app.state.db.session() as session:  # type: ignore[attr-defined]
        now = datetime.now(UTC) + timedelta(minutes=minutes_later)
        return escalate_due(session, app.state.bus, app.state.settings, now)  # type: ignore[attr-defined]


def escalations(client: TestClient) -> list[Event]:
    from sqlalchemy import select

    with client.app.state.db.session() as session:  # type: ignore[attr-defined]
        return list(session.scalars(select(Event).where(Event.type == ALERT_ESCALATED)))


def murugan(client: TestClient) -> dict[str, object]:
    did = str(seed_id("discharge:murugan"))
    return next(d for d in client.get("/api/v1/discharges").json() if d["id"] == did)


def test_an_unopened_alert_goes_to_the_other_doctors_then_the_ward(client: TestClient) -> None:
    # The seeded alert came in 45 minutes ago: past 30 min, not yet 60.
    assert run(client, 0) == 1
    assert murugan(client)["alert_escalated_to"] == "other_doctors"
    assert run(client, 0) == 0  # each level fires once
    assert run(client, 20) == 1  # 65 minutes: the ward
    assert run(client, 90) == 0
    levels = sorted((e.payload["level"], e.payload["to"]) for e in escalations(client))
    assert levels == [(1, "other_doctors"), (2, "ward")]
    ward = next(e for e in escalations(client) if e.payload["to"] == "ward")
    assert ward.payload["ward_phone"]
    assert murugan(client)["alert_escalated_to"] == "ward"
    timeline = client.get(f"/api/v1/timeline/discharges/{seed_id('discharge:murugan')}").json()
    assert any("escalated to the ward" in e["title"] for e in timeline["entries"])


def test_an_opened_alert_is_not_escalated(client: TestClient) -> None:
    rid = murugan(client)["alert_report_id"]
    client.get(f"/api/v1/reports/{rid}")
    client.patch(f"/api/v1/reports/{rid}", json={"status": "seen"})
    assert murugan(client)["alert_opened"] is True
    assert run(client, 0) == 0


def test_a_handled_alert_is_not_escalated(client: TestClient) -> None:
    did = seed_id("discharge:murugan")
    client.post(f"/api/v1/discharges/{did}/alert/handled", json={"action": "called_patient"})
    assert run(client, 120) == 0
