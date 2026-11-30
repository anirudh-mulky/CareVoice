import uuid
from typing import Any

from fastapi.testclient import TestClient
from pydantic import BaseModel
from sqlalchemy import func, select

from app.core import models as m
from app.core.db import Base, Database
from app.core.events import DISCHARGE_APPROVED, DomainEvent
from app.modules.demo.service import seed_id
from app.providers.base import ProviderKind

RAMESH = (
    "Ramesh, 68, cataract right eye, standard template, "
    "diabetic so check sugar daily, language Kannada."
)
UNCLEAR = "Ramesh, 68, cataract right eye, language Kannada, add timolol drops"


def extract(client: TestClient, transcript: str) -> dict[str, Any]:
    res = client.post("/api/v1/discharges/extract", json={"transcript": transcript})
    assert res.status_code == 200, res.text
    body: dict[str, Any] = res.json()
    return body


def draft(client: TestClient, card: dict[str, Any]) -> dict[str, Any]:
    res = client.post("/api/v1/discharges", json=card)
    assert res.status_code == 201, res.text
    body: dict[str, Any] = res.json()
    return body


def count(db: Database, model: type[Base], *where: Any) -> int:
    with db.session() as s:
        return s.scalar(select(func.count()).select_from(model).where(*where)) or 0


def db_of(client: TestClient) -> Database:
    database: Database = client.app.state.db  # type: ignore[attr-defined]
    return database


# --- Extraction -------------------------------------------------------------------


def test_the_ramesh_sentence_fills_the_card(client: TestClient) -> None:
    body = extract(client, RAMESH)
    card = body["card"]
    assert card["patient_name"] == "Ramesh"
    assert card["age"] == 68
    assert card["template_name"] == "Cataract surgery"
    assert card["template_id"] == str(seed_id("template:cataract"))
    assert card["side"] == "right"
    assert card["language"] == "kn"
    assert card["extra_instructions"] == ["Diabetic so check sugar daily"]
    assert body["unclear_fields"] == []
    assert body["matched_patient"]["id"] == str(seed_id("patient:ramesh"))
    assert body["source"] == "rules"


def test_an_unclear_dose_is_flagged(client: TestClient) -> None:
    body = extract(client, UNCLEAR)
    assert body["unclear_fields"] == ["extra_instructions[0]"]
    assert body["card"]["extra_instructions"] == ["Add timolol drops"]


def test_extraction_saves_nothing(client: TestClient) -> None:
    before = count(db_of(client), m.Discharge)
    extract(client, RAMESH)
    assert count(db_of(client), m.Discharge) == before


def test_template_picker_lists_latest_templates(client: TestClient) -> None:
    names = {t["name"] for t in client.get("/api/v1/discharges/templates").json()}
    assert names == {"Cataract surgery", "C-section"}


# --- Drafts ---------------------------------------------------------------------------


def test_draft_reuses_the_existing_patient(client: TestClient) -> None:
    patients_before = count(db_of(client), m.Patient)
    out = draft(client, extract(client, RAMESH)["card"])
    assert out["status"] == "draft"
    assert out["patient"]["id"] == str(seed_id("patient:ramesh"))
    assert out["recovery_day"] == 1
    assert count(db_of(client), m.Patient) == patients_before


def test_draft_creates_a_new_patient_and_carer(client: TestClient) -> None:
    card = extract(
        client, "Lakshmi, 61, cataract left eye, language Tamil, daughter phone 98450 12345"
    )["card"]
    out = draft(client, card)
    assert out["patient"]["name"] == "Lakshmi"
    assert out["patient"]["preferred_language"] == "ta"
    assert out["card"]["carer_phone"] == "+919845012345"
    assert out["unclear_fields"] == []


def test_draft_needs_a_name_and_template(client: TestClient) -> None:
    res = client.post("/api/v1/discharges", json={"age": 40, "language": "kn"})
    assert res.status_code == 422
    error = res.json()["error"]
    assert error["code"] == "missing_required"
    assert "patient_name" in error["details"]["unclear_fields"]


def test_editing_the_card_recomputes_unclear_fields(client: TestClient) -> None:
    out = draft(client, extract(client, UNCLEAR)["card"])
    assert out["unclear_fields"] == ["extra_instructions[0]"]
    fixed = out["card"] | {"extra_instructions": ["Timolol 0.5% 1 drop twice daily"]}
    res = client.patch(f"/api/v1/discharges/{out['id']}", json=fixed)
    assert res.status_code == 200
    assert res.json()["unclear_fields"] == []


# --- Approval gate --------------------------------------------------------------------


def test_approve_is_blocked_while_fields_are_unclear(client: TestClient) -> None:
    out = draft(client, extract(client, UNCLEAR)["card"])
    res = client.post(f"/api/v1/discharges/{out['id']}/approve")
    assert res.status_code == 422
    error = res.json()["error"]
    assert error["code"] == "unclear_fields"
    assert error["details"]["unclear_fields"] == ["extra_instructions[0]"]
    # Nothing was sent and nothing was published.
    assert client.get(f"/api/v1/discharges/{out['id']}").json()["status"] == "draft"
    assert (
        count(
            db_of(client),
            m.Event,
            m.Event.type == DISCHARGE_APPROVED,
            m.Event.discharge_id == uuid.UUID(out["id"]),
        )
        == 0
    )


def test_a_missing_age_also_blocks(client: TestClient) -> None:
    out = draft(client, extract(client, "Kavya, cataract right eye, language Kannada")["card"])
    assert out["patient"]["age"] is None
    assert "age" in out["unclear_fields"]
    assert client.post(f"/api/v1/discharges/{out['id']}/approve").status_code == 422


def test_approve_sends_and_publishes_once(client: TestClient) -> None:
    received: list[DomainEvent] = []
    client.app.state.bus.subscribe(DISCHARGE_APPROVED, lambda e, _s: received.append(e))  # type: ignore[attr-defined]
    out = draft(client, extract(client, RAMESH)["card"])

    first = client.post(
        f"/api/v1/discharges/{out['id']}/approve", headers={"Idempotency-Key": "tap-1"}
    )
    assert first.status_code == 200
    assert first.json()["outcome"] == "approved"
    assert first.json()["discharge"]["status"] == "sent"
    assert first.json()["discharge"]["approved_at"] is not None

    payload = received[0].payload
    assert payload["patient_id"] == str(seed_id("patient:ramesh"))
    assert payload["language"] == "kn"
    assert payload["extra_instructions"] == ["Diabetic so check sugar daily"]
    assert payload["carer_ids"] == [str(seed_id("carer:ramesh-kiran"))]


def test_double_tap_on_approve_never_sends_twice(client: TestClient) -> None:
    received: list[DomainEvent] = []
    client.app.state.bus.subscribe(DISCHARGE_APPROVED, lambda e, _s: received.append(e))  # type: ignore[attr-defined]
    out = draft(client, extract(client, RAMESH)["card"])
    url = f"/api/v1/discharges/{out['id']}/approve"

    first = client.post(url, headers={"Idempotency-Key": "tap-1"}).json()
    second = client.post(url, headers={"Idempotency-Key": "tap-1"}).json()
    third = client.post(url).json()

    assert first["outcome"] == "approved"
    assert second["outcome"] == third["outcome"] == "already_approved"
    assert second["discharge"]["approved_at"] == first["discharge"]["approved_at"]
    assert len(received) == 1
    assert (
        count(
            db_of(client),
            m.Event,
            m.Event.type == DISCHARGE_APPROVED,
            m.Event.discharge_id == uuid.UUID(out["id"]),
        )
        == 1
    )


def test_a_sent_discharge_cannot_be_edited(client: TestClient) -> None:
    out = draft(client, extract(client, RAMESH)["card"])
    client.post(f"/api/v1/discharges/{out['id']}/approve")
    res = client.patch(f"/api/v1/discharges/{out['id']}", json=out["card"])
    assert res.status_code == 409
    assert res.json()["error"]["code"] == "not_draft"


def test_unknown_discharge_is_404_in_the_error_shape(client: TestClient) -> None:
    res = client.post("/api/v1/discharges/00000000-0000-0000-0000-000000000000/approve")
    assert res.status_code == 404
    assert res.json()["error"]["code"] == "not_found"


# --- Dashboard list -------------------------------------------------------------------


def test_list_puts_alerts_first_and_filters_by_status(client: TestClient) -> None:
    items = client.get("/api/v1/discharges").json()
    assert items[0]["status"] == "alert"
    assert items[0]["patient_name"] == "Murugan"
    assert items[0]["recovery_day"] == 3
    understood = client.get("/api/v1/discharges", params={"status": "understood"}).json()
    assert [i["patient_name"] for i in understood] == ["Sunita"]


def test_llm_unclear_flags_become_field_names(client: TestClient) -> None:
    """A real LLM sometimes quotes an instruction instead of naming its field."""

    class QuotingLLM:
        name = "fake"

        async def json(self, task: str, prompt: str, schema: type[BaseModel]) -> BaseModel:
            return schema.model_validate(
                {
                    "patient_name": "Ramesh",
                    "age": 68,
                    "template_name": "Cataract surgery",
                    "side": "right",
                    "language": "kn",
                    "extra_instructions": ["check sugar daily", "add timolol drops"],
                    "unclear_fields": ["Add timolol drops", "extra_instructions[1]", "nonsense"],
                }
            )

    client.app.state.providers._active[ProviderKind.llm] = QuotingLLM()  # type: ignore[attr-defined]
    body = client.post("/api/v1/discharges/extract", json={"transcript": "anything"}).json()
    assert body["source"] == "llm"
    assert body["unclear_fields"] == ["extra_instructions[1]"]


class _ForgetfulLLM:
    """A real LLM that reads the sentence well but leaves out a dosed medicine (seen live)."""

    name = "fake"

    def __init__(self, extras: list[str]) -> None:
        self.extras = extras

    async def json(self, task: str, prompt: str, schema: type[BaseModel]) -> BaseModel:
        return schema.model_validate(
            {
                "patient_name": "Meena",
                "age": 70,
                "template_name": "Cataract surgery",
                "side": "right",
                "language": "ta",
                "extra_instructions": self.extras,
                "unclear_fields": [],
            }
        )


DOSED = (
    "Meena, 70, cataract right eye, standard template, diabetic so check sugar daily, "
    "Timolol 0.5% eye drops 1 drop twice a day for 30 days, language Tamil."
)


def test_an_instruction_the_llm_drops_is_added_back(client: TestClient) -> None:
    client.app.state.providers._active[ProviderKind.llm] = _ForgetfulLLM(["Check sugar daily"])  # type: ignore[attr-defined]
    body = client.post("/api/v1/discharges/extract", json={"transcript": DOSED}).json()
    extras = body["card"]["extra_instructions"]
    # The dropped medicine is back, whole (the decimal kept), and the reworded sugar line
    # is not duplicated.
    assert extras == ["Check sugar daily", "Timolol 0.5% eye drops 1 drop twice a day for 30 days"]
    assert body["unclear_fields"] == []


def test_the_rule_engine_keeps_decimals_in_one_instruction(client: TestClient) -> None:
    body = client.post("/api/v1/discharges/extract", json={"transcript": DOSED}).json()
    assert body["source"] == "rules"
    assert (
        "Timolol 0.5% eye drops 1 drop twice a day for 30 days"
        in body["card"]["extra_instructions"]
    )


LAKSHMI = (
    "Lakshmi Devi, 64 years, cataract surgery on the right eye, standard cataract template, "
    "she is diabetic so check her blood sugar every morning, add Timolol 0.5% eye drops, one "
    "drop twice a day for 30 days, no driving for two weeks, language Kannada, daughter's "
    "phone 98450 12345."
)


def test_instructions_stay_whole_and_leftovers_are_dropped(client: TestClient) -> None:
    body = client.post("/api/v1/discharges/extract", json={"transcript": LAKSHMI}).json()
    assert body["card"]["extra_instructions"] == [
        "She is diabetic so check her blood sugar every morning",
        "Add timolol 0.5% eye drops, one drop twice a day for 30 days",
        "No driving for two weeks",
    ]
    assert body["unclear_fields"] == []


def test_the_safety_net_never_adds_fragments(client: TestClient) -> None:
    groq_like = [
        "she is diabetic so check her blood sugar every morning",
        "add Timolol 0.5% eye drops, one drop twice a day for 30 days",
        "no driving for two weeks",
    ]
    client.app.state.providers._active[ProviderKind.llm] = _ForgetfulLLM(groq_like)  # type: ignore[attr-defined]
    body = client.post("/api/v1/discharges/extract", json={"transcript": LAKSHMI}).json()
    extras = body["card"]["extra_instructions"]
    assert len(extras) == 3 and "On the" not in extras
    assert extras[0].startswith("She is diabetic")  # capitalised


def test_two_people_with_one_name_are_not_merged(client: TestClient) -> None:
    """Seen live: a second "Lakshmi Devi" reused the first one's record and language."""

    def discharge(sentence: str) -> dict[str, Any]:
        card = client.post("/api/v1/discharges/extract", json={"transcript": sentence}).json()
        out: dict[str, Any] = client.post("/api/v1/discharges", json=card["card"]).json()
        return out

    first = discharge("Lakshmi Devi, 64, cataract right eye, standard template, language Kannada.")
    other = client.post(
        "/api/v1/discharges/extract",
        json={"transcript": "Lakshmi Devi, 30, C-section, standard template, language Hindi."},
    ).json()
    assert other["matched_patient"] is None  # a different person
    second = client.post("/api/v1/discharges", json=other["card"]).json()
    assert second["patient"]["id"] != first["patient"]["id"]
    # The same person again (a year older) is still recognised.
    older = "Lakshmi Devi, 65, cataract left eye, standard template, language Kannada."
    again = client.post("/api/v1/discharges/extract", json={"transcript": older}).json()
    assert again["matched_patient"]["id"] == first["patient"]["id"]


def test_safety_net_adds_back_medicines_only() -> None:
    from app.modules.discharges.service import missing_extras

    found = ["Check blood sugar every morning", "Do not wash the head for one week"]
    rules = [
        "Use the standard",
        "He is diabetic",
        "Carriers phone number is",
        "Timolol 0.5% 1 drop twice a day",
    ]
    assert missing_extras(found, rules) == ["Timolol 0.5% 1 drop twice a day"]
