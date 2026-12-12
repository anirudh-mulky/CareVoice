"""Bhashini translation against a mocked Bhashini (no keys, no network in tests), and the
Sarvam backup when Bhashini fails."""

import json
from collections.abc import Callable
from pathlib import Path
from typing import Any

import httpx2
import pytest

from app.providers.base import ProviderError, ProviderKind, ProviderState
from app.providers.bhashini.client import (
    CONFIG_URL,
    BhashiniClient,
    BhashiniTranslator,
    bhashini_code,
)
from app.providers.failover import ChainTranslator
from app.providers.registry import ProviderRegistry
from tests.support import make_settings

pytestmark = pytest.mark.anyio
Handler = Callable[[httpx2.Request], httpx2.Response]
COMPUTE_URL = "https://dhruva.example.test/services/inference/pipeline"

CONFIG_REPLY: dict[str, Any] = {
    "pipelineResponseConfig": [
        {
            "taskType": "translation",
            "config": [
                {
                    "serviceId": "ai4bharat/indictrans-test",
                    "language": {"sourceLanguage": "en", "targetLanguage": "mr"},
                }
            ],
        }
    ],
    "pipelineInferenceAPIEndPoint": {
        "callbackUrl": COMPUTE_URL,
        "inferenceApiKey": {"name": "Authorization", "value": "inference-test-key"},
    },
}


def fake_bhashini(seen: list[httpx2.Request], compute: dict[str, Any] | None = None) -> Handler:
    def handler(request: httpx2.Request) -> httpx2.Response:
        seen.append(request)
        if str(request.url) == CONFIG_URL:
            return httpx2.Response(200, json=CONFIG_REPLY)
        text = json.loads(request.content)["inputData"]["input"][0]["source"]
        return httpx2.Response(
            200,
            json=compute
            or {
                "pipelineResponse": [
                    {
                        "taskType": "translation",
                        "output": [{"source": text, "target": f"मराठी: {text}"}],
                    }
                ]
            },
        )

    return handler


def translator(tmp_path: Path, handler: Handler) -> BhashiniTranslator:
    client = BhashiniClient(
        "user-test", "ulca-test-key", make_settings(tmp_path), httpx2.MockTransport(handler)
    )
    return BhashiniTranslator(client)


async def test_translates_through_config_then_compute(tmp_path: Path) -> None:
    seen: list[httpx2.Request] = []
    out = await translator(tmp_path, fake_bhashini(seen)).translate("Wash your hands.", "en", "mr")
    assert out == "मराठी: Wash your hands."

    config, compute = seen
    assert config.headers["userID"] == "user-test"
    assert config.headers["ulcaApiKey"] == "ulca-test-key"
    body = json.loads(config.content)
    assert body["pipelineRequestConfig"]["pipelineId"] == "64392f96daac500b55c543cd"
    assert body["pipelineTasks"][0]["config"]["language"] == {
        "sourceLanguage": "en",
        "targetLanguage": "mr",
    }

    assert str(compute.url) == COMPUTE_URL
    assert compute.headers["Authorization"] == "inference-test-key"
    task = json.loads(compute.content)["pipelineTasks"][0]
    assert task["config"]["serviceId"] == "ai4bharat/indictrans-test"


async def test_the_route_is_asked_once_per_language_pair(tmp_path: Path) -> None:
    seen: list[httpx2.Request] = []
    bhashini = translator(tmp_path, fake_bhashini(seen))
    await bhashini.translate("One.", "en", "mr")
    await bhashini.translate("Two.", "en", "mr")
    assert [str(r.url) for r in seen].count(CONFIG_URL) == 1


async def test_reads_the_bare_task_reply_too(tmp_path: Path) -> None:
    seen: list[httpx2.Request] = []
    bare = {"taskType": "translation", "output": [{"source": "Hi", "target": "नमस्कार"}]}
    out = await translator(tmp_path, fake_bhashini(seen, bare)).translate("Hi", "en", "mr")
    assert out == "नमस्कार"


async def test_same_language_and_empty_text_make_no_call(tmp_path: Path) -> None:
    seen: list[httpx2.Request] = []
    bhashini = translator(tmp_path, fake_bhashini(seen))
    assert await bhashini.translate("Hello", "en", "en") == "Hello"
    assert await bhashini.translate("  ", "en", "mr") == "  "
    assert seen == []


@pytest.mark.parametrize("status", [401, 500])
async def test_errors_become_provider_errors(tmp_path: Path, status: int) -> None:
    bhashini = translator(tmp_path, lambda r: httpx2.Response(status, json={}))
    with pytest.raises(ProviderError):
        await bhashini.translate("Hello", "en", "mr")


async def test_an_unsupported_language_pair_is_a_provider_error(tmp_path: Path) -> None:
    bhashini = translator(
        tmp_path, lambda r: httpx2.Response(200, json={"pipelineResponseConfig": []})
    )
    with pytest.raises(ProviderError, match="no translation model"):
        await bhashini.translate("Hello", "en", "sat")


def test_konkani_uses_bhashinis_code() -> None:
    assert bhashini_code("kok") == "gom"
    assert bhashini_code("mr-IN") == "mr"


class Fake:
    def __init__(self, name: str, answer: str | None) -> None:
        self.name = name
        self.answer = answer

    async def translate(self, text: str, src: str, dst: str) -> str:
        if self.answer is None:
            raise ProviderError(f"{self.name} down")
        return self.answer


async def test_sarvam_answers_when_bhashini_fails() -> None:
    chain = ChainTranslator(Fake("bhashini", None), Fake("sarvam", "from sarvam"))
    assert await chain.translate("Hello", "en", "mr") == "from sarvam"


async def test_bhashini_answers_first_when_it_works() -> None:
    chain = ChainTranslator(Fake("bhashini", "from bhashini"), Fake("sarvam", "from sarvam"))
    assert await chain.translate("Hello", "en", "mr") == "from bhashini"


async def test_when_every_translator_fails_the_error_is_raised() -> None:
    chain = ChainTranslator(Fake("bhashini", None), Fake("sarvam", None))
    with pytest.raises(ProviderError, match="sarvam down"):
        await chain.translate("Hello", "en", "mr")


def translator_status(registry: ProviderRegistry) -> Any:
    return next(s for s in registry.statuses() if s.kind is ProviderKind.translator)


def test_registry_uses_bhashini_with_sarvam_as_backup(tmp_path: Path) -> None:
    registry = ProviderRegistry(
        make_settings(
            tmp_path,
            provider_mode="real",
            translate_provider="bhashini",
            bhashini_api_key="ulca-test-key",
            bhashini_user_id="user-test",
            sarvam_api_key="sarvam-test-key",
        )
    )
    status = translator_status(registry)
    assert (status.mode, status.active, status.status) == ("real", "bhashini", ProviderState.ok)
    chain = registry.translator.primary  # type: ignore[attr-defined]
    assert isinstance(chain, ChainTranslator)
    assert [t.name for t in chain.translators] == ["bhashini", "sarvam"]


def test_registry_uses_bhashini_alone_without_a_sarvam_key(tmp_path: Path) -> None:
    registry = ProviderRegistry(
        make_settings(
            tmp_path,
            provider_mode="real",
            translate_provider="bhashini",
            bhashini_api_key="ulca-test-key",
            bhashini_user_id="user-test",
            sarvam_api_key="",
        )
    )
    assert isinstance(registry.translator.primary, BhashiniTranslator)  # type: ignore[attr-defined]


def test_a_missing_user_id_falls_back_to_demo_without_crashing(tmp_path: Path) -> None:
    registry = ProviderRegistry(
        make_settings(
            tmp_path,
            provider_mode="real",
            translate_provider="bhashini",
            bhashini_api_key="ulca-test-key",
        )
    )
    status = translator_status(registry)
    assert status.mode == "demo"
    assert "BHASHINI_USER_ID" in status.detail
