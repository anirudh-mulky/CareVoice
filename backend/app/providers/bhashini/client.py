"""Bhashini (https://bhashini.gitbook.io/bhashini-apis): the Government of India's free
translation service for India's 22 scheduled languages.

Two calls per translation:
1. Config (once per language pair, then cached): ULCA tells us which model serves the pair,
   the address to call and the key to send it.
2. Compute: the text goes to that address and comes back translated.

Errors become ProviderError, so the next translator in the chain (Sarvam, then the
phrasebook) answers instead.
"""

import logging
from dataclasses import dataclass
from typing import Any

import httpx2

from app.core.config import Settings
from app.providers.base import ProviderError
from app.providers.sarvam.client import chunks
from app.rules.languages import base

logger = logging.getLogger("carevoice.providers.bhashini")
CONFIG_URL = "https://meity-auth.ulcacontrib.org/ulca/apis/v0/model/getModelsPipeline"
TRANSLATE_MAX_CHARS = 1000  # keep each request short; long texts go sentence by sentence
# Where our language codes differ from Bhashini's ISO 639 codes.
CODES = {"kok": "gom"}


def bhashini_code(lang: str) -> str:
    code = base(lang)
    return CODES.get(code, code)


@dataclass(frozen=True)
class Route:
    """What the config call says to use for one language pair."""

    url: str
    auth_header: str
    auth_value: str
    service_id: str


class BhashiniClient:
    """Calls Bhashini with a fresh connection per request (event handlers run each job in a
    short-lived event loop; a client kept between calls would belong to a closed loop)."""

    def __init__(
        self,
        user_id: str,
        api_key: str,
        settings: Settings,
        transport: httpx2.AsyncBaseTransport | None = None,
    ) -> None:
        self.settings = settings
        self._user_id = user_id
        self._api_key = api_key
        self._transport = transport
        self._routes: dict[tuple[str, str], Route] = {}

    async def _post(self, url: str, headers: dict[str, str], body: dict[str, Any]) -> Any:
        try:
            async with httpx2.AsyncClient(
                timeout=self.settings.provider_timeout_seconds, transport=self._transport
            ) as http:
                response = await http.post(url, headers=headers, json=body)
        except httpx2.HTTPError as exc:
            raise ProviderError(f"Bhashini: {type(exc).__name__}") from exc
        if response.status_code >= 400:
            # Never log keys or the patient's words; the status is enough.
            logger.warning("Bhashini call failed: %s", response.status_code)
            raise ProviderError(f"Bhashini: {response.status_code}")
        try:
            return response.json()
        except ValueError as exc:
            raise ProviderError("Bhashini returned something that is not JSON") from exc

    async def route(self, src: str, dst: str) -> Route:
        """The model, address and key for src -> dst, asked once and then remembered."""
        pair = (src, dst)
        if pair in self._routes:
            return self._routes[pair]
        data = await self._post(
            CONFIG_URL,
            {"userID": self._user_id, "ulcaApiKey": self._api_key},
            {
                "pipelineTasks": [
                    {
                        "taskType": "translation",
                        "config": {"language": {"sourceLanguage": src, "targetLanguage": dst}},
                    }
                ],
                "pipelineRequestConfig": {"pipelineId": self.settings.bhashini_pipeline_id},
            },
        )
        try:
            endpoint = data["pipelineInferenceAPIEndPoint"]
            service_id = next(
                str(config["serviceId"])
                for task in data["pipelineResponseConfig"]
                if task.get("taskType") == "translation"
                for config in task["config"]
            )
            found = Route(
                url=str(endpoint["callbackUrl"]),
                auth_header=str(endpoint["inferenceApiKey"]["name"]),
                auth_value=str(endpoint["inferenceApiKey"]["value"]),
                service_id=service_id,
            )
        except (KeyError, TypeError, StopIteration) as exc:
            raise ProviderError(f"Bhashini has no translation model for {src} -> {dst}") from exc
        self._routes[pair] = found
        return found

    async def translate_piece(self, text: str, src: str, dst: str) -> str:
        found = await self.route(src, dst)
        data = await self._post(
            found.url,
            {found.auth_header: found.auth_value},
            {
                "pipelineTasks": [
                    {
                        "taskType": "translation",
                        "config": {
                            "language": {"sourceLanguage": src, "targetLanguage": dst},
                            "serviceId": found.service_id,
                        },
                    }
                ],
                "inputData": {"input": [{"source": text}]},
            },
        )
        try:
            # Translation-only calls answer {"pipelineResponse": [{"output": [...]}]}; the
            # docs also show the bare {"output": [...]} task, so read either.
            task = data["pipelineResponse"][0] if "pipelineResponse" in data else data
            target = str(task["output"][0]["target"] or "")
        except (KeyError, IndexError, TypeError) as exc:
            raise ProviderError("Bhashini returned no translation") from exc
        if not target.strip():
            raise ProviderError("Bhashini returned no translation")
        return target


class BhashiniTranslator:
    name = "bhashini"

    def __init__(self, client: BhashiniClient) -> None:
        self.client = client

    async def translate(self, text: str, src: str, dst: str) -> str:
        if base(src) == base(dst) or not text.strip():
            return text
        s, d = bhashini_code(src), bhashini_code(dst)
        out = [
            await self.client.translate_piece(piece, s, d)
            for piece in chunks(text.strip(), TRANSLATE_MAX_CHARS)
        ]
        return " ".join(out).strip()
