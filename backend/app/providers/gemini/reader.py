"""Google Gemini (https://aistudio.google.com/docs/image-understanding), used to read photos
and scanned PDFs of discharge summaries into text, and to turn a whole multi-page case sheet
into the case record (a request too big for Groq's free tier). Gemini is strong at documents:
tables, stamps and handwriting.

The free tier lets Google use what is sent to improve its products: send it only synthetic
or demo summaries. Real patients need a billing-enabled (paid) key, where content is not used.
Errors become ProviderError, so the next reader (the LLM's own vision model) answers instead.
"""

import base64
import json
import logging
from typing import Any, TypeVar

import httpx2
from pydantic import BaseModel

from app.core.config import Settings
from app.providers.base import READ_DOCUMENT_PROMPT, ProviderError

logger = logging.getLogger("carevoice.providers.gemini")
BASE_URL = "https://generativelanguage.googleapis.com/v1beta/models"
READABLE = {"image/jpeg", "image/png", "image/webp", "application/pdf"}
JSON_TIMEOUT_SECONDS = 90.0  # a whole record takes longer than one page
SchemaT = TypeVar("SchemaT", bound=BaseModel)


class GeminiReader:
    name = "gemini"

    def __init__(
        self, api_key: str, settings: Settings, transport: httpx2.AsyncBaseTransport | None = None
    ) -> None:
        self.settings = settings
        self.model = settings.gemini_vision_model
        self._api_key = api_key
        self._transport = transport

    async def read_document(self, data: bytes, mime_type: str) -> str:
        """A photo (or scanned PDF) of a printed summary as plain text, copied line by line."""
        if mime_type not in READABLE:
            raise ProviderError(f"Gemini cannot read {mime_type}")
        body: dict[str, Any] = {
            "contents": [
                {
                    "parts": [
                        {"text": READ_DOCUMENT_PROMPT},
                        {
                            "inline_data": {
                                "mime_type": mime_type,
                                "data": base64.b64encode(data).decode("ascii"),
                            }
                        },
                    ]
                }
            ],
        }
        candidate, text = await self._generate(body, self.settings.gemini_timeout_seconds)
        if candidate.get("finishReason") not in (None, "STOP", "MAX_TOKENS") or not text:
            raise ProviderError(f"Gemini could not read it ({candidate.get('finishReason')})")
        return text

    async def json(self, task: str, prompt: str, schema: type[SchemaT]) -> SchemaT:
        """The task's prompt -> its output model, as JSON (checked here; extra keys ignored)."""
        shape = json.dumps(schema.model_json_schema(), separators=(",", ":"))
        body: dict[str, Any] = {
            "contents": [
                {
                    "parts": [
                        {
                            "text": f"{prompt}\n\nAnswer with one JSON object only, "
                            f"matching this JSON Schema:\n{shape}"
                        }
                    ]
                }
            ],
            "generationConfig": {"responseMimeType": "application/json"},
        }
        candidate, text = await self._generate(
            body, max(JSON_TIMEOUT_SECONDS, self.settings.gemini_timeout_seconds)
        )
        if candidate.get("finishReason") not in (None, "STOP") or not text:
            raise ProviderError(f"Gemini gave no JSON for {task} ({candidate.get('finishReason')})")
        try:
            data = json.loads(text)
        except ValueError as exc:
            raise ProviderError(f"Gemini gave bad JSON for {task}") from exc
        # Gemini writes null for a whole empty section ("carer": null); the model's own empty
        # default means the same, so drop nulls. A wrong shape still raises ValidationError.
        return schema.model_validate(_without_nulls(data))

    async def _generate(self, body: dict[str, Any], timeout: float) -> tuple[dict[str, Any], str]:
        if self.settings.gemini_thinking_level:
            config = body.setdefault("generationConfig", {})
            config["thinkingConfig"] = {"thinkingLevel": self.settings.gemini_thinking_level}
        try:
            # A fresh connection per call: event handlers run in short-lived event loops.
            async with httpx2.AsyncClient(timeout=timeout, transport=self._transport) as http:
                response = await http.post(
                    f"{BASE_URL}/{self.model}:generateContent",
                    headers={"x-goog-api-key": self._api_key},  # in a header, never the URL
                    json=body,
                )
        except httpx2.HTTPError as exc:
            raise ProviderError(f"Gemini: {type(exc).__name__}") from exc
        if response.status_code >= 400:
            # Never log the key or the document; the status is enough.
            logger.warning("Gemini request failed: HTTP %s", response.status_code)
            raise ProviderError(f"Gemini HTTP {response.status_code}")
        reply: dict[str, Any] = {}
        try:
            reply = response.json()
            candidate: dict[str, Any] = reply["candidates"][0]
            text = "".join(str(p.get("text") or "") for p in candidate["content"]["parts"]).strip()
        except (ValueError, KeyError, IndexError, TypeError) as exc:
            blocked = (reply.get("promptFeedback") or {}).get("blockReason")
            raise ProviderError(f"Gemini gave no text (blocked: {blocked})") from exc
        return candidate, text


def _without_nulls(value: Any) -> Any:
    if isinstance(value, dict):
        return {k: _without_nulls(v) for k, v in value.items() if v is not None}
    if isinstance(value, list):
        return [_without_nulls(v) for v in value]
    return value
