"""A card in a language its template has no translation for is translated live, once,
saved unchecked, and labelled for the patient until a doctor marks it checked."""

from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from app.core import models as m
from app.core.events import TRANSLATION_DRAFTED
from app.modules.delivery.tests.test_delivery_api import approve, db_of, home, links
from app.providers.base import ProviderKind


class FakeTranslator:
    """Marks every line with its target language and remembers what it was asked.
    `fail_on`: a line it cannot translate (a provider error half way through the card)."""

    name = "fake"

    def __init__(self, fail_on: str | None = None) -> None:
        self.asked: list[str] = []
        self.fail_on = fail_on

    async def translate(self, text: str, src: str, dst: str) -> str:
        self.asked.append(text)
        if self.fail_on and self.fail_on in text:
            raise RuntimeError("provider down")
        return text if src == dst else f"[{dst}] {text}"


def use(client: TestClient, translator: Any) -> None:
    client.app.state.providers._active[ProviderKind.translator] = translator  # type: ignore[attr-defined]


def to_marathi(client: TestClient, token: str) -> dict[str, Any]:
    res = client.put(f"/api/v1/patient/{token}/language", json={"language": "mr"})
    assert res.status_code == 200, res.text
    return home(client, token)


def saved(client: TestClient, lang: str) -> list[m.TemplateTranslation]:
    with db_of(client).session() as session:
        return list(
            session.scalars(
                select(m.TemplateTranslation).where(m.TemplateTranslation.language == lang)
            )
        )


def test_picking_marathi_translates_the_card_live(client: TestClient) -> None:
    token = links(client, approve(client))["patient"]
    fake = FakeTranslator()
    use(client, fake)

    page = to_marathi(client, token)
    card = page["card"]
    assert card["language"] == "mr"
    assert card["translated"] is True
    assert all(flag.startswith("[mr] ") for flag in card["red_flags"])
    assert card["dos"][0].startswith("[mr] ")
    assert card["machine_note"].startswith("[mr] This card was translated automatically")

    rows = saved(client, "mr")
    assert len(rows) == 1
    assert rows[0].verified_by is None
    assert rows[0].content["machine"] is True

    with db_of(client).session() as session:
        types = list(session.scalars(select(m.Event.type)))
    assert types.count(TRANSLATION_DRAFTED) == 1


def test_the_translation_is_made_once_and_reused(client: TestClient) -> None:
    token = links(client, approve(client))["patient"]
    fake = FakeTranslator()
    use(client, fake)
    to_marathi(client, token)
    flag = "Sudden drop or loss of vision"
    assert fake.asked.count(flag) == 1

    home(client, token)
    home(client, token)
    assert fake.asked.count(flag) == 1  # the template is not translated again
    assert len(saved(client, "mr")) == 1


def test_a_failing_translator_leaves_the_card_in_english(client: TestClient) -> None:
    token = links(client, approve(client))["patient"]
    use(client, FakeTranslator(fail_on="Increasing redness of the eye"))

    card = to_marathi(client, token)["card"]
    assert card["language"] == "en"
    assert card["translated"] is False
    assert card["machine_note"] is None
    assert saved(client, "mr") == []


def test_demo_mode_saves_nothing(client: TestClient) -> None:
    token = links(client, approve(client))["patient"]
    card = to_marathi(client, token)["card"]  # the demo translator knows no template lines
    assert card["language"] == "en"
    assert saved(client, "mr") == []


@pytest.mark.parametrize("lang", ["kn", "ta"])  # the cataract template's stored languages
def test_stored_translations_are_not_replaced(client: TestClient, lang: str) -> None:
    token = links(client, approve(client))["patient"]
    fake = FakeTranslator()
    use(client, fake)
    client.put(f"/api/v1/patient/{token}/language", json={"language": lang})
    card = home(client, token)["card"]
    assert card["language"] == lang
    assert card["machine_note"] is None
    assert not any(flag.startswith("[") for flag in card["red_flags"])


def test_doctors_see_it_unchecked_and_can_check_it(client: TestClient) -> None:
    discharge_id = approve(client)
    token = links(client, discharge_id)["patient"]
    use(client, FakeTranslator())
    to_marathi(client, token)

    template_id = str(saved(client, "mr")[0].template_id)
    summary = next(t for t in client.get("/api/v1/templates").json() if t["id"] == template_id)
    assert "mr" in summary["unchecked_languages"]

    res = client.post(f"/api/v1/templates/{template_id}/translations/mr/check")
    assert res.status_code == 200, res.text
    card = home(client, token)["card"]
    assert card["language"] == "mr"
    assert card["machine_note"] is None  # checked: no "translated automatically" note
