"""The recovery brief for the follow-up visit: English, from the record, about 30 seconds."""

from fastapi.testclient import TestClient

from app.modules.demo.service import seed_id
from app.modules.teachback.tests.test_teachback_api import FULL, approve, say, tokens


def brief(client: TestClient, discharge_id: str) -> dict[str, object]:
    res = client.get(f"/api/v1/discharges/{discharge_id}/brief")
    assert res.status_code == 200, res.text
    body: dict[str, object] = res.json()
    return body


def test_an_open_alert_leads_the_brief(client: TestClient) -> None:
    body = brief(client, str(seed_id("discharge:murugan")))
    text = str(body["text"])
    assert text.startswith("Patient: Murugan Selvam, 55.")
    assert "1 alert: day 3: increasing redness of the eye" in text
    assert "An alert is still open." in body["open_items"]  # type: ignore[operator]
    assert len(text.split()) < 110  # about 30 seconds read aloud


def test_the_brief_says_who_answered_teach_back(client: TestClient) -> None:
    discharge_id = approve(client)
    say(client, tokens(client, discharge_id)["carer"], FULL)
    text = str(brief(client, discharge_id)["text"])
    assert "Teach-back: Understood, on try 1, answered by the carer." in text
    assert "Red flags: None reported." in text
    assert text.endswith("Nothing open.")


def test_a_summary_discharge_brief_carries_allergies_and_conditions(client: TestClient) -> None:
    from app.modules.discharges.tests.test_summary_api import SAMPLE

    card = client.post(
        "/api/v1/discharges/summary",
        content=SAMPLE.encode(),
        headers={"content-type": "text/plain"},
    ).json()["card"] | {"language": "kn"}
    saved = client.post("/api/v1/discharges", json=card).json()
    text = str(brief(client, saved["id"])["text"])
    assert "Discharged for: Senile mature cataract, right eye" in text
    assert "Allergic to Sulfa drugs (rash); Type 2 diabetes mellitus, Hypertension." in text


def test_the_brief_is_staff_only(anon: TestClient) -> None:
    res = anon.get(f"/api/v1/discharges/{seed_id('discharge:murugan')}/brief")
    assert res.status_code == 401
