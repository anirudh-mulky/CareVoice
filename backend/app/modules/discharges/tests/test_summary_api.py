"""Snap the discharge summary: the signed summary, not a second dictation, fills the card."""

import base64
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.ai.tasks.common import TemplateRef
from app.ai.tasks.extract_summary.rules import extract_summary
from app.ai.tasks.extract_summary.schema import ExtractSummaryInput
from app.modules.demo.service import seed_id
from app.providers.base import ProviderError, ProviderKind
from tests.support import CONSENT

SAMPLE = (Path(__file__).parents[3] / "seed" / "sample_summary.txt").read_text("utf-8")
TEMPLATES = [
    TemplateRef(name="Cataract surgery", condition="cataract"),
    TemplateRef(name="C-section", condition="caesarean section"),
]


def snap(client: TestClient, body: bytes | str, kind: str = "text/plain") -> Any:
    data = body.encode("utf-8") if isinstance(body, str) else body
    return client.post("/api/v1/discharges/summary", content=data, headers={"content-type": kind})


def read(client: TestClient, body: str) -> dict[str, Any]:
    res = snap(client, body)
    assert res.status_code == 200, res.text
    out: dict[str, Any] = res.json()
    return out


# --- The rule reader ------------------------------------------------------------------


def test_the_rules_read_every_heading_of_the_sample() -> None:
    out = extract_summary(ExtractSummaryInput(summary_text=SAMPLE, templates=TEMPLATES))
    assert out.patient_name == "Ramesh Kumar"
    assert (out.age, out.sex, out.side) == (68, "male", "right")
    assert out.template_name == "Cataract surgery"
    assert out.allergies_recorded and out.allergies == ["Sulfa drugs (rash)"]
    assert out.conditions == ["Type 2 diabetes mellitus", "Hypertension"]
    assert [m.name for m in out.medicines] == [
        "Moxifloxacin 0.5%",
        "Prednisolone Acetate 1%",
        "Metformin",
        "Amlodipine",
    ]
    metformin = out.medicines[2]
    assert (metformin.dose, metformin.frequency, metformin.usual) == ("500 mg", "twice a day", True)
    assert out.medicines[1].duration_days == 28  # "x 4 weeks"
    assert "Do not rub or press the operated eye" in out.instructions
    assert out.follow_up == "Eye OPD, on 18/12/2026, with this summary"
    assert out.unclear_fields == []


@pytest.mark.parametrize("line", ["Allergies: NKDA", "Known allergies: No known drug allergies"])
def test_no_known_allergies_is_recorded_as_none(line: str) -> None:
    out = extract_summary(
        ExtractSummaryInput(summary_text=f"Name: Asha\nAge/Sex: 30/F\n{line}", templates=TEMPLATES)
    )
    assert out.allergies_recorded and out.allergies == []


def test_a_missing_allergy_line_and_dose_are_flagged_never_guessed() -> None:
    text = "Name: Asha\nAge: 30\nDiagnosis: LSCS\nMedicines on discharge:\n1. Tab Cefuroxime"
    out = extract_summary(ExtractSummaryInput(summary_text=text, templates=TEMPLATES))
    assert out.template_name == "C-section"
    assert out.medicines[0].dose is None
    assert "allergies" in out.unclear_fields
    assert "medicines[0]" in out.unclear_fields


def test_dosing_codes_and_patterns_are_spelled_out() -> None:
    text = "Medicines:\n1. Tab Paracetamol 500 mg 1-0-1 x 5 days\n2. Tab Pantoprazole 40 mg OD"
    meds = extract_summary(ExtractSummaryInput(summary_text=text, templates=TEMPLATES)).medicines
    assert (meds[0].frequency, meds[0].duration_days) == ("twice a day", 5)
    assert meds[1].frequency == "once a day"


# --- The API --------------------------------------------------------------------------


def test_the_sample_summary_fills_the_card(client: TestClient) -> None:
    body = read(client, SAMPLE)
    card = body["card"]
    assert body["read_via"] == "text"
    assert card["source"] == "summary"
    assert card["patient_name"] == "Ramesh Kumar"
    assert card["template_id"] == str(seed_id("template:cataract"))
    assert card["patient_phone"] == "+919845012345"
    assert card["allergies"] == ["Sulfa drugs (rash)"]
    assert "Type 2 diabetes mellitus" in card["conditions"]
    assert card["diagnosis"].startswith("Senile mature cataract, right eye; Phaco")
    lines = card["extra_instructions"]
    # Moxifloxacin and prednisolone are on the template already: a note, not a second line.
    assert not any(line.startswith("Moxifloxacin") for line in lines)
    assert any("template already lists" in n for n in body["notes"])
    assert "Metformin 500 mg twice a day, after food" in lines
    assert any(line.startswith("You are allergic to: Sulfa drugs") for line in lines)
    assert "Your follow-up visit: Eye OPD, on 18/12/2026, with this summary" in lines
    # Advice the cataract template already gives is not said twice.
    assert "Do not rub or press the operated eye" not in lines
    assert "Check your blood sugar every morning" in lines
    assert any("already on the template" in n for n in body["notes"])
    # A new patient: the language is the one thing staff still pick.
    assert body["unclear_fields"] == ["language"]


def test_a_summary_card_saves_and_approves_with_its_fields(client: TestClient) -> None:
    card = read(client, SAMPLE)["card"] | {"language": "kn"}
    out = client.post("/api/v1/discharges", json=card)
    assert out.status_code == 201, out.text
    saved = out.json()
    assert saved["unclear_fields"] == []
    assert saved["card"]["allergies"] == ["Sulfa drugs (rash)"]
    assert saved["card"]["source"] == "summary"
    res = client.post(f"/api/v1/discharges/{saved['id']}/approve", json=CONSENT)
    assert res.status_code == 200, res.text
    # Metformin (dose and frequency) joins the medicine list and its reminders.
    approved = client.get(f"/api/v1/discharges/{saved['id']}").json()
    assert approved["status"] == "sent"


def test_a_summary_without_allergies_cannot_be_approved_until_staff_record_them(
    client: TestClient,
) -> None:
    text = SAMPLE.replace("Allergies: Sulfa drugs (rash)\n", "")
    card = read(client, text)["card"] | {"language": "kn"}
    assert card["allergies"] is None
    saved = client.post("/api/v1/discharges", json=card).json()
    assert "allergies" in saved["unclear_fields"]
    assert "no allergy line" in saved["hints"]["allergies"]["message"]
    fixed = client.patch(
        f"/api/v1/discharges/{saved['id']}", json=saved["card"] | {"allergies": []}
    ).json()
    assert "allergies" not in fixed["unclear_fields"]


def test_a_template_medicine_the_patient_is_allergic_to_blocks_approval(
    client: TestClient,
) -> None:
    text = SAMPLE.replace("Sulfa drugs (rash)", "Moxifloxacin (swelling)")
    card = read(client, text)["card"] | {"language": "kn"}
    saved = client.post("/api/v1/discharges", json=card).json()
    assert "allergies" in saved["unclear_fields"]
    hint = saved["hints"]["allergies"]
    assert hint["can_confirm"] and "Moxifloxacin" in hint["message"]
    blocked = client.post(f"/api/v1/discharges/{saved['id']}/approve", json=CONSENT)
    assert blocked.status_code == 422
    checked = client.patch(
        f"/api/v1/discharges/{saved['id']}", json=saved["card"] | {"allergy_checked": True}
    ).json()
    assert "allergies" not in checked["unclear_fields"]


def test_a_photo_needs_the_ai_key_in_demo_mode(client: TestClient) -> None:
    res = snap(client, b"\xff\xd8\xff\xe0 fake jpeg", "image/jpeg")
    assert res.status_code == 422
    assert res.json()["error"]["code"] == "photo_needs_ai"


def test_a_photo_is_read_by_the_vision_model_then_extracted(client: TestClient) -> None:
    class Vision:
        name = "fake-vision"

        async def read_document(self, data: bytes, mime_type: str) -> str:
            assert mime_type == "image/png"
            return SAMPLE

        async def json(self, task: str, prompt: str, schema: Any) -> Any:
            raise ProviderError("this fake only reads photos")

    providers = client.app.state.providers  # type: ignore[attr-defined]
    original = providers._active[ProviderKind.llm]
    providers._active[ProviderKind.llm] = Vision()
    try:
        res = snap(client, b"\x89PNG fake", "image/png")
    finally:
        providers._active[ProviderKind.llm] = original
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["read_via"] == "photo"
    assert body["notes"][0].startswith("Read from a photo")
    # The fake LLM fails the JSON step, so the rule engine reads the text and asks for review.
    assert body["source"] == "rules_fallback" and body["needs_review"]
    assert body["card"]["patient_name"] == "Ramesh Kumar"


@pytest.mark.parametrize(
    ("kind", "code"),
    [("application/zip", "unsupported_document"), ("text/plain", "empty_document")],
)
def test_bad_uploads_are_refused_kindly(client: TestClient, kind: str, code: str) -> None:
    res = snap(client, b"PK\x03\x04" if kind == "application/zip" else b"  ", kind)
    assert res.json()["error"]["code"] == code


def test_a_pdf_with_no_text_layer_needs_a_photo_reader(client: TestClient) -> None:
    res = snap(client, b"%PDF-1.4 not really a pdf", "application/pdf")
    assert res.status_code == 422
    assert res.json()["error"]["code"] in {"unreadable_document", "photo_needs_ai"}


def test_the_sample_summary_is_served_for_printing(client: TestClient) -> None:
    res = client.get("/api/v1/discharges/summary/sample")
    assert res.status_code == 200
    assert res.headers["content-type"].startswith("text/plain")
    assert "SYNTHETIC DEMO DOCUMENT" in res.text


def test_an_invented_dose_from_the_ai_is_flagged_for_the_doctor(client: TestClient) -> None:
    class Inventive:
        """An AI that reads the summary but writes Metformin's dose wrong."""

        name = "fake-llm"

        async def json(self, task: str, prompt: str, schema: Any) -> Any:
            out = extract_summary(ExtractSummaryInput(summary_text=SAMPLE, templates=TEMPLATES))
            metformin = next(m for m in out.medicines if m.name.startswith("Metformin"))
            metformin.dose = "1000 mg"  # the summary says 500 mg
            return out

    providers = client.app.state.providers  # type: ignore[attr-defined]
    original = providers._active[ProviderKind.llm]
    providers._active[ProviderKind.llm] = Inventive()
    try:
        body = read(client, SAMPLE)
    finally:
        providers._active[ProviderKind.llm] = original
    assert any("Metformin" in n and "dose was not found" in n for n in body["notes"])
    flagged = [
        body["card"]["extra_instructions"][int(f[19:-1])]
        for f in body["unclear_fields"]
        if f.startswith("extra_instructions[")
    ]
    assert any("Metformin" in line for line in flagged)


# --- Several pages, read once all are in ------------------------------------------------

PAGE_1, _, PAGE_2 = SAMPLE.partition("Medicines")
PAGE_2 = "Medicines" + PAGE_2


def snap_pages(client: TestClient, pages: list[tuple[bytes, str]]) -> Any:
    body = {
        "pages": [
            {"content_type": kind, "data": base64.b64encode(data).decode()} for data, kind in pages
        ]
    }
    return client.post("/api/v1/discharges/summary/pages", json=body)


class PageVision:
    """Reads fake photos: each one's bytes name the page of the sample it shows."""

    name = "fake-vision"

    def __init__(self) -> None:
        self.read: list[bytes] = []

    async def read_document(self, data: bytes, mime_type: str) -> str:
        self.read.append(data)
        if data == b"page-unreadable":
            raise ProviderError("blurred")
        return PAGE_1 if data == b"page-1" else PAGE_2

    async def json(self, task: str, prompt: str, schema: Any) -> Any:
        raise ProviderError("this fake only reads photos")


@pytest.fixture
def vision(client: TestClient) -> Any:
    providers = client.app.state.providers  # type: ignore[attr-defined]
    original = providers._active[ProviderKind.llm]
    fake = PageVision()
    providers._active[ProviderKind.llm] = fake
    yield fake
    providers._active[ProviderKind.llm] = original


def test_two_photos_of_one_summary_make_one_card_with_both_pages(
    client: TestClient, vision: PageVision
) -> None:
    assert "Medicines" not in PAGE_1 and PAGE_2.startswith("Medicines")
    res = snap_pages(client, [(b"page-1", "image/jpeg"), (b"page-2", "image/jpeg")])
    assert res.status_code == 200, res.text
    body = res.json()
    assert sorted(vision.read) == [b"page-1", b"page-2"]  # each page read once
    assert body["read_via"] == "photo"
    assert body["notes"][0].startswith("Read from a photo")
    # Page 1 gave the patient, page 2 the medicines: both are on the one card.
    assert body["card"]["patient_name"] == "Ramesh Kumar"
    one_page = read(client, SAMPLE)
    assert len(body["card"]["extra_instructions"]) == len(one_page["card"]["extra_instructions"])
    assert body["card"]["diagnosis"] == one_page["card"]["diagnosis"]


def test_one_photo_alone_is_missing_what_the_next_page_holds(
    client: TestClient, vision: PageVision
) -> None:
    whole = snap_pages(client, [(b"page-1", "image/jpeg"), (b"page-2", "image/jpeg")]).json()
    first = snap_pages(client, [(b"page-1", "image/jpeg")]).json()
    assert len(first["card"]["extra_instructions"]) < len(whole["card"]["extra_instructions"])


def test_a_page_that_cannot_be_read_says_which_page(client: TestClient, vision: PageVision) -> None:
    res = snap_pages(client, [(b"page-1", "image/jpeg"), (b"page-unreadable", "image/png")])
    assert res.status_code == 502
    error = res.json()["error"]
    assert error["code"] == "document_not_read"
    assert error["message"].startswith("Page 2:")


def test_pages_must_be_photos_or_pdfs_and_at_most_ten(client: TestClient) -> None:
    assert snap_pages(client, [(b"hello", "text/plain")]).status_code == 422
    assert snap_pages(client, []).status_code == 422
    eleven = [(b"page-1", "image/jpeg")] * 11
    assert snap_pages(client, eleven).status_code == 422


def test_pages_in_demo_mode_need_the_ai_key(client: TestClient) -> None:
    res = snap_pages(client, [(b"\xff\xd8 fake", "image/jpeg"), (b"\xff\xd8 two", "image/jpeg")])
    assert res.status_code == 422
    assert res.json()["error"]["code"] == "photo_needs_ai"
