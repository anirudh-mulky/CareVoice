"""Groq LLM adapter, against mocked HTTP (no key, no network)."""

import json
from collections.abc import Callable
from pathlib import Path
from typing import Any

import httpx2
import pytest

from app.ai.tasks.analyse_symptom.schema import Symptom
from app.ai.tasks.extract_discharge.schema import Discharge
from app.ai.tasks.score_teachback.schema import TeachBack
from app.providers.base import ProviderError, ProviderKind, ProviderState
from app.providers.llm.groq import GroqLLM, resolved_schema, strict_schema
from app.providers.registry import ProviderRegistry
from app.providers.translate.llm import LLMTranslator
from tests.support import make_settings

Handler = Callable[[httpx2.Request], httpx2.Response]
pytestmark = pytest.mark.anyio


def groq(tmp_path: Path, handler: Handler, **settings: Any) -> GroqLLM:
    return GroqLLM(
        "gsk-test-123", make_settings(tmp_path, **settings), transport=httpx2.MockTransport(handler)
    )


def reply(content: Any, finish: str = "stop") -> httpx2.Response:
    text = content if isinstance(content, str) else json.dumps(content)
    return httpx2.Response(
        200,
        json={
            "id": "c1",
            "object": "chat.completion",
            "choices": [
                {
                    "index": 0,
                    "message": {"role": "assistant", "content": text},
                    "finish_reason": finish,
                }
            ],
        },
    )


def walk(node: Any) -> list[dict[str, Any]]:
    found: list[dict[str, Any]] = []
    if isinstance(node, dict):
        found.append(node)
        for v in node.values():
            found += walk(v)
    elif isinstance(node, list):
        for v in node:
            found += walk(v)
    return found


def test_strict_schema_lists_every_field_and_allows_no_extras() -> None:
    schema = strict_schema(resolved_schema(Symptom))
    objects = [n for n in walk(schema) if n.get("type") == "object"]
    assert len(objects) >= 3  # Symptom, SymptomItem, SuggestedRemedy (refs inlined)
    for obj in objects:
        assert obj["additionalProperties"] is False
        assert set(obj["required"]) == set(obj["properties"])
    assert "$ref" not in json.dumps(schema) and "default" not in json.dumps(schema)
    # An optional list may now be null; the required ones stay as they were.
    assert {"type": "null"} in schema["properties"]["symptoms"]["anyOf"]
    assert schema["properties"]["summary_en"] == {"type": "string"}


async def test_groq_sends_a_strict_schema_and_returns_the_parsed_result(tmp_path: Path) -> None:
    seen: list[httpx2.Request] = []

    def handler(request: httpx2.Request) -> httpx2.Response:
        seen.append(request)
        return reply(
            {"mentioned_flag_ids": ["rf_redness"], "missed_flag_ids": None, "passed": False}
        )

    result = await groq(tmp_path, handler).json("score_teachback", "PROMPT", TeachBack)
    # The forced null became the model's default, not an error.
    assert result == TeachBack(mentioned_flag_ids=["rf_redness"], missed_flag_ids=[], passed=False)
    request = seen[0]
    assert str(request.url) == "https://api.groq.com/openai/v1/chat/completions"
    assert request.headers["authorization"] == "Bearer gsk-test-123"
    body = json.loads(request.content)
    assert body["model"] == "openai/gpt-oss-120b"
    assert body["messages"] == [{"role": "user", "content": "PROMPT"}]
    assert body["reasoning_effort"] == "low"
    fmt = body["response_format"]
    assert fmt["type"] == "json_schema"
    assert fmt["json_schema"]["name"] == "score_teachback" and fmt["json_schema"]["strict"] is True


async def test_nulls_in_nested_objects_fall_back_to_defaults(tmp_path: Path) -> None:
    answer = {
        "summary_en": "Red eye with pain",
        "read_back_native": "ಕಣ್ಣು ಕೆಂಪಾಗಿದೆ, ನೋವಿದೆ",
        "symptoms": [
            {
                "name_en": "redness",
                "body_part": "eye",
                "severity_words": None,
                "onset": None,
                "duration": None,
            }
        ],
        "matched_flag_ids": ["rf_redness"],
        "matched_minor_ids": None,
        "suggested_remedies": None,
        "confidence": "high",
    }
    result = await groq(tmp_path, lambda _r: reply(answer)).json("analyse_symptom", "P", Symptom)
    assert result.symptoms[0].body_part == "eye" and result.matched_minor_ids == []


async def test_model_and_nullable_fields_from_settings(tmp_path: Path) -> None:
    def handler(request: httpx2.Request) -> httpx2.Response:
        body = json.loads(request.content)
        assert body["model"] == "llama-3.3-70b-versatile" and "reasoning_effort" not in body
        return reply(
            {
                "patient_name": "Ramesh",
                "age": 68,
                "template_name": None,
                "side": "right",
                "extra_instructions": None,
                "language": "kn",
                "carer_phone": None,
                "unclear_fields": None,
            }
        )

    llm = groq(tmp_path, handler, llm_model="llama-3.3-70b-versatile")
    result = await llm.json("extract_discharge", "P", Discharge)
    assert (result.patient_name, result.age, result.extra_instructions) == ("Ramesh", 68, [])


async def test_a_refused_schema_is_retried_in_json_mode(tmp_path: Path) -> None:
    bodies: list[dict[str, Any]] = []

    def handler(request: httpx2.Request) -> httpx2.Response:
        bodies.append(json.loads(request.content))
        if len(bodies) == 1:
            return httpx2.Response(
                400, json={"error": {"message": "schema", "type": "invalid_request_error"}}
            )
        return reply({"mentioned_flag_ids": [], "missed_flag_ids": [], "passed": True})

    result = await groq(tmp_path, handler).json("score_teachback", "PROMPT", TeachBack)
    assert result.passed is True
    assert bodies[1]["response_format"] == {"type": "json_object"}
    assert "JSON schema" in bodies[1]["messages"][0]["content"]


@pytest.mark.parametrize(
    "response",
    [
        httpx2.Response(401, json={"error": {"message": "x", "type": "invalid_api_key"}}),
        httpx2.Response(429, json={"error": {"message": "x", "type": "rate_limit_exceeded"}}),
        httpx2.Response(503, text="down"),
        reply("not json"),
        reply({"passed": "maybe"}),
        reply('{"passed": tr', finish="length"),
    ],
)
async def test_groq_failures_become_provider_errors(
    tmp_path: Path, response: httpx2.Response
) -> None:
    with pytest.raises(ProviderError) as err:
        await groq(tmp_path, lambda _r: response).json("score_teachback", "P", TeachBack)
    assert "gsk-test" not in str(err.value)


async def test_network_failure_is_a_provider_error(tmp_path: Path) -> None:
    def handler(request: httpx2.Request) -> httpx2.Response:
        raise httpx2.ConnectError("down")

    with pytest.raises(ProviderError):
        await groq(tmp_path, handler).json("score_teachback", "P", TeachBack)


async def test_groq_can_translate(tmp_path: Path) -> None:
    llm = groq(tmp_path, lambda _r: reply({"translated_text": "ಪ್ರತಿದಿನ ಸಕ್ಕರೆ ಪರೀಕ್ಷಿಸಿ"}))
    assert await LLMTranslator(llm).translate("Check sugar daily", "en", "kn") == (
        "ಪ್ರತಿದಿನ ಸಕ್ಕರೆ ಪರೀಕ್ಷಿಸಿ"
    )


def test_registry_uses_groq_with_its_key(tmp_path: Path) -> None:
    registry = ProviderRegistry(
        make_settings(
            tmp_path,
            provider_mode="real",
            llm_provider="groq",
            llm_api_key="gsk-x",
            translate_provider="llm",
        )
    )
    assert isinstance(registry.llm, GroqLLM)
    statuses = {s.kind: s for s in registry.statuses()}
    assert statuses[ProviderKind.llm].mode == "real"
    assert statuses[ProviderKind.translator].mode == "real"
    assert registry.translator.name == "llm:groq"


def test_groq_without_a_key_stays_in_demo(tmp_path: Path) -> None:
    registry = ProviderRegistry(make_settings(tmp_path, provider_mode="real", llm_provider="groq"))
    status = next(s for s in registry.statuses() if s.kind is ProviderKind.llm)
    assert status.status is ProviderState.key_not_set and status.active == "demo"


def _sarvam_and_groq(tmp_path: Path, **extra: Any) -> ProviderRegistry:
    return ProviderRegistry(
        make_settings(
            tmp_path,
            provider_mode="real",
            translate_provider="sarvam",
            sarvam_api_key="sk-x",
            llm_provider="groq",
            llm_api_key="gsk-x",
            **extra,
        )
    )


async def test_the_patients_words_reach_the_doctor_through_the_llm(tmp_path: Path) -> None:
    registry = _sarvam_and_groq(tmp_path)
    calls: list[tuple[str, str, str]] = []

    class FakeLLMTranslate:
        name = "groq"

        async def json(self, task: str, prompt: str, schema: Any) -> Any:
            calls.append(("llm", task, prompt))
            return schema.model_validate({"translated_text": "A lot of itching near the stitches."})

    class FakeSarvam:
        name = "sarvam"

        async def translate(self, text: str, src: str, dst: str) -> str:
            calls.append(("sarvam", src, dst))
            return "ಸಕ್ಕರೆ"

    translator = registry.translator
    translator.to_english.llm = FakeLLMTranslate()  # type: ignore[attr-defined]
    translator.default.primary = FakeSarvam()  # type: ignore[attr-defined]
    english = await translator.translate("टांकों के पास बहुत खुजली", "hi", "en")
    assert english == "A lot of itching near the stitches."
    assert "itching is not pain" in calls[0][2]
    # Towards the patient, Sarvam still translates.
    assert await translator.translate("Check sugar", "en", "kn") == "ಸಕ್ಕರೆ"
    assert calls[-1] == ("sarvam", "en", "kn")


async def test_if_the_llm_fails_the_usual_translator_answers(tmp_path: Path) -> None:
    registry = _sarvam_and_groq(tmp_path)

    class Broken:
        name = "groq"

        async def json(self, task: str, prompt: str, schema: Any) -> Any:
            raise ProviderError("429")

    class FakeSarvam:
        name = "sarvam"

        async def translate(self, text: str, src: str, dst: str) -> str:
            return "Itching near the stitches."

    registry.translator.to_english.llm = Broken()  # type: ignore[attr-defined]
    registry.translator.default.primary = FakeSarvam()  # type: ignore[attr-defined]
    assert await registry.translator.translate("खुजली", "hi", "en") == "Itching near the stitches."


def test_to_english_via_llm_can_be_turned_off(tmp_path: Path) -> None:
    registry = _sarvam_and_groq(tmp_path, translate_to_english_with_llm=False)
    assert not hasattr(registry.translator, "to_english")
    demo_llm = ProviderRegistry(
        make_settings(
            tmp_path, provider_mode="real", translate_provider="sarvam", sarvam_api_key="k"
        )
    )
    assert not hasattr(demo_llm.translator, "to_english")  # no real LLM, nothing changes
