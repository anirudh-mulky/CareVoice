"""The long case-record task goes to Gemini first (Groq's free tier cannot take it), then the
usual LLM, then the rule reader. A bad or missing answer never stops the read."""

import json
from pathlib import Path
from typing import Any

import httpx2
import pytest

from app.ai.registry import Source, run_task
from app.ai.tasks.extract_case_record.schema import CaseRecord, ExtractCaseRecordInput, PageText
from app.modules.discharges.service import SAMPLE_SUMMARY
from app.providers.base import ProviderError, ProviderKind
from app.providers.gemini.reader import GeminiReader
from app.providers.registry import ProviderRegistry
from tests.support import make_settings

pytestmark = pytest.mark.anyio
PAGES = ExtractCaseRecordInput(
    pages=[PageText(n=1, text=SAMPLE_SUMMARY.read_text("utf-8"))], templates=[]
)


def reply(text: str, finish: str = "STOP") -> dict[str, Any]:
    return {"candidates": [{"content": {"parts": [{"text": text}]}, "finishReason": finish}]}


def gemini(
    tmp_path: Path, answer: dict[str, Any] | int, seen: list[dict[str, Any]]
) -> GeminiReader:
    def handler(request: httpx2.Request) -> httpx2.Response:
        seen.append(
            {"headers": dict(request.headers), "url": str(request.url)}
            | json.loads(request.content)
        )
        if isinstance(answer, int):
            return httpx2.Response(answer, json={"error": {}})
        return httpx2.Response(200, json=answer)

    return GeminiReader("gemini-test-key", make_settings(tmp_path), httpx2.MockTransport(handler))


class Groq:
    name = "groq"

    def __init__(self, fail: bool) -> None:
        self.fail = fail
        self.calls = 0

    async def json(self, task: str, prompt: str, schema: Any) -> Any:
        self.calls += 1
        if self.fail:
            raise ProviderError("Groq HTTP 413 tokens")
        return schema.model_validate({"patient_name": "From Groq"})


def providers(tmp_path: Path, reader: Any, llm: Any) -> ProviderRegistry:
    reg = ProviderRegistry(make_settings(tmp_path))
    reg._active[ProviderKind.llm] = llm
    reg.photo_reader = reader
    return reg


async def test_gemini_answers_the_case_record_as_json(tmp_path: Path) -> None:
    seen: list[dict[str, Any]] = []
    answer = reply(
        json.dumps(
            {"patient_name": "Ramesh Kumar", "age_years": 68, "extra": 1, "carer": None}
        )  # null for a whole section means "not on the page"
    )
    groq = Groq(fail=True)
    result = await run_task(
        providers(tmp_path, gemini(tmp_path, answer, seen), groq), "extract_case_record", PAGES
    )
    assert result.source is Source.llm
    assert isinstance(result.output, CaseRecord) and result.output.patient_name == "Ramesh Kumar"
    assert groq.calls == 0  # Groq is never asked when Gemini answers
    body = seen[0]
    assert body["generationConfig"]["responseMimeType"] == "application/json"
    assert "Ramesh Kumar" in body["contents"][0]["parts"][0]["text"]  # the pages are in the prompt
    assert "gemini-test-key" not in body["url"]  # the key goes in a header
    assert body["headers"]["x-goog-api-key"] == "gemini-test-key"


@pytest.mark.parametrize(
    "answer", [500, reply("not json"), reply('{"patient_name": "half"', finish="MAX_TOKENS")]
)
async def test_a_gemini_failure_falls_back_to_the_llm(tmp_path: Path, answer: Any) -> None:
    seen: list[dict[str, Any]] = []
    groq = Groq(fail=False)
    result = await run_task(
        providers(tmp_path, gemini(tmp_path, answer, seen), groq), "extract_case_record", PAGES
    )
    assert result.output.patient_name == "From Groq" and result.source is Source.llm
    assert len(seen) == 1  # one try on Gemini


async def test_when_both_fail_the_rule_reader_answers(tmp_path: Path) -> None:
    seen: list[dict[str, Any]] = []
    result = await run_task(
        providers(tmp_path, gemini(tmp_path, 500, seen), Groq(fail=True)),
        "extract_case_record",
        PAGES,
    )
    assert result.source is Source.rules_fallback and result.needs_review
    assert result.output.patient_name == "Ramesh Kumar"


async def test_short_tasks_never_go_to_gemini(tmp_path: Path) -> None:
    from app.ai.tasks.edit_case_record.schema import EditCaseRecordInput

    seen: list[dict[str, Any]] = []
    groq = Groq(fail=True)
    await run_task(
        providers(tmp_path, gemini(tmp_path, reply("{}"), seen), groq),
        "edit_case_record",
        EditCaseRecordInput(record=CaseRecord(), transcript="add allergy to sulfa"),
    )
    assert seen == [] and groq.calls == 2
