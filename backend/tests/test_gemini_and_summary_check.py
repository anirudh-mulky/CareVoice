"""Gemini reads summary photos first (the LLM's vision model is the backup), and every
medicine read from a summary must be found in its text."""

import json
from collections.abc import Callable
from pathlib import Path
from typing import Any

import httpx2
import pytest

from app.ai.document import summary_text
from app.ai.tasks.extract_summary.check import unfound
from app.ai.tasks.extract_summary.schema import DischargeSummary, SummaryMedicine
from app.core.errors import AppError
from app.providers.base import ProviderError
from app.providers.gemini.reader import GeminiReader
from app.providers.registry import ProviderRegistry
from tests.support import make_settings

pytestmark = pytest.mark.anyio
Handler = Callable[[httpx2.Request], httpx2.Response]
SUMMARY = (
    "Discharge medicines:\n"
    "1. E/D Moxifloxacin 0.5% 1 drop 4 times a day x 1 week\n"
    "2. Tab Metformin 500 mg BD after food\n"
)


# --- The check -----------------------------------------------------------------------------


def summary(*meds: SummaryMedicine) -> DischargeSummary:
    return DischargeSummary(medicines=list(meds))


def test_medicines_found_in_the_text_pass() -> None:
    s = summary(
        SummaryMedicine(name="Moxifloxacin 0.5%", dose="1 drop", frequency="4 times a day"),
        SummaryMedicine(name="Metformin", dose="500 mg", frequency="twice a day"),
    )
    assert unfound(s, SUMMARY) == []


def test_an_abbreviated_frequency_backs_up_the_number() -> None:
    # "BD" in the text backs "2 times a day" in the reading.
    s = summary(SummaryMedicine(name="Metformin", dose="500 mg", frequency="2 times a day"))
    assert unfound(s, SUMMARY) == []


def test_an_invented_dose_is_flagged() -> None:
    s = summary(SummaryMedicine(name="Metformin", dose="1000 mg", frequency="twice a day"))
    assert unfound(s, SUMMARY) == [(0, "dose")]


def test_a_medicine_not_in_the_text_is_flagged() -> None:
    s = summary(SummaryMedicine(name="Timolol", dose="1 drop"))
    assert unfound(s, SUMMARY) == [(0, "name")]


def test_a_frequency_not_in_the_text_is_flagged() -> None:
    s = summary(SummaryMedicine(name="Moxifloxacin", dose="1 drop", frequency="6 times a day"))
    assert unfound(s, SUMMARY) == [(0, "frequency")]


# --- Gemini --------------------------------------------------------------------------------


def gemini(tmp_path: Path, handler: Handler) -> GeminiReader:
    return GeminiReader("gemini-test-key", make_settings(tmp_path), httpx2.MockTransport(handler))


async def test_gemini_sends_the_photo_and_reads_the_text(tmp_path: Path) -> None:
    seen: list[httpx2.Request] = []

    def handler(request: httpx2.Request) -> httpx2.Response:
        seen.append(request)
        return httpx2.Response(
            200,
            json={
                "candidates": [{"content": {"parts": [{"text": SUMMARY}]}, "finishReason": "STOP"}]
            },
        )

    text = await gemini(tmp_path, handler).read_document(b"\x89PNG photo", "image/png")
    assert text == SUMMARY.strip()
    request = seen[0]
    assert request.url.path.endswith("/models/gemini-3.8-flash:generateContent")
    assert request.headers["x-goog-api-key"] == "gemini-test-key"
    assert "key=" not in str(request.url)  # the key never goes in the address
    part = json.loads(request.content)["contents"][0]["parts"][1]["inline_data"]
    assert part["mime_type"] == "image/png" and part["data"]
    config = json.loads(request.content)["generationConfig"]
    assert config == {"thinkingConfig": {"thinkingLevel": "low"}}  # faster reading


async def test_gemini_reads_scanned_pdfs_too(tmp_path: Path) -> None:
    reply = {"candidates": [{"content": {"parts": [{"text": "x"}]}, "finishReason": "STOP"}]}
    reader = gemini(tmp_path, lambda r: httpx2.Response(200, json=reply))
    assert await reader.read_document(b"%PDF", "application/pdf") == "x"


@pytest.mark.parametrize(
    "reply",
    [
        {"promptFeedback": {"blockReason": "SAFETY"}},
        {"candidates": [{"content": {"parts": [{"text": ""}]}, "finishReason": "STOP"}]},
        {"candidates": [{"content": {"parts": [{"text": "half"}]}, "finishReason": "SAFETY"}]},
    ],
)
async def test_a_blocked_or_empty_answer_is_an_error(tmp_path: Path, reply: dict[str, Any]) -> None:
    reader = gemini(tmp_path, lambda r: httpx2.Response(200, json=reply))
    with pytest.raises(ProviderError):
        await reader.read_document(b"img", "image/jpeg")


async def test_an_http_error_is_a_provider_error(tmp_path: Path) -> None:
    reader = gemini(tmp_path, lambda r: httpx2.Response(429, json={}))
    with pytest.raises(ProviderError, match="429"):
        await reader.read_document(b"img", "image/jpeg")


# --- Reader order --------------------------------------------------------------------------


class Reader:
    def __init__(self, name: str, answer: str | None) -> None:
        self.name = name
        self.answer = answer
        self.calls = 0

    async def read_document(self, data: bytes, mime_type: str) -> str:
        self.calls += 1
        if self.answer is None:
            raise ProviderError(f"{self.name} failed")
        return self.answer

    async def json(self, task: str, prompt: str, schema: Any) -> Any:
        raise ProviderError("reads only")


def registry_with(tmp_path: Path, photo: Reader | None, llm: Reader) -> ProviderRegistry:
    registry = ProviderRegistry(make_settings(tmp_path))
    registry.photo_reader = photo
    from app.providers.base import ProviderKind

    registry._active[ProviderKind.llm] = llm
    return registry


async def test_gemini_reads_first(tmp_path: Path) -> None:
    llm = Reader("groq", "from groq")
    registry = registry_with(tmp_path, Reader("gemini", "from gemini"), llm)
    doc = await summary_text(registry, b"img", "image/jpeg")
    assert doc.text == "from gemini" and doc.read_via == "photo"
    assert llm.calls == 0


async def test_the_llm_reads_when_gemini_fails(tmp_path: Path) -> None:
    registry = registry_with(tmp_path, Reader("gemini", None), Reader("groq", "from groq"))
    assert (await summary_text(registry, b"img", "image/jpeg")).text == "from groq"


async def test_when_every_reader_fails_the_nurse_is_asked_to_retake(tmp_path: Path) -> None:
    registry = registry_with(tmp_path, Reader("gemini", None), Reader("groq", None))
    with pytest.raises(AppError) as error:
        await summary_text(registry, b"img", "image/jpeg")
    assert error.value.code == "document_not_read"


def test_gemini_is_used_only_in_real_mode_with_a_key(tmp_path: Path) -> None:
    real = ProviderRegistry(
        make_settings(tmp_path, provider_mode="real", gemini_api_key="gemini-test-key")
    )
    assert isinstance(real.photo_reader, GeminiReader)
    assert ProviderRegistry(make_settings(tmp_path, provider_mode="real")).photo_reader is None
    demo = ProviderRegistry(make_settings(tmp_path, gemini_api_key="gemini-test-key"))
    assert demo.photo_reader is None
