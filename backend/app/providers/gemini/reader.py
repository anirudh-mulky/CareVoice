"""Google Gemini (https://aistudio.google.com/docs/image-understanding), used only to read
photos and scanned PDFs of discharge summaries into text. Gemini is strong at documents:
tables, stamps and handwriting.

The free tier lets Google use what is sent to improve its products: send it only synthetic
or demo summaries. Real patients need a billing-enabled (paid) key, where content is not used.
Errors become ProviderError, so the next reader (the LLM's own vision model) answers instead.
"""

import base64
import logging
from typing import Any

import httpx2

from app.core.config import Settings
from app.providers.base import READ_DOCUMENT_PROMPT, ProviderError

logger = logging.getLogger("carevoice.providers.gemini")
BASE_URL = "https://generativelanguage.googleapis.com/v1beta/models"
READABLE = {"image/jpeg", "image/png", "image/webp", "application/pdf"}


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
        if self.settings.gemini_thinking_level:
            body["generationConfig"] = {
                "thinkingConfig": {"thinkingLevel": self.settings.gemini_thinking_level}
            }
        try:
            # A fresh connection per call: event handlers run in short-lived event loops.
            async with httpx2.AsyncClient(
                timeout=self.settings.gemini_timeout_seconds, transport=self._transport
            ) as http:
                response = await http.post(
                    f"{BASE_URL}/{self.model}:generateContent",
                    headers={"x-goog-api-key": self._api_key},  # in a header, never the URL
                    json=body,
                )
        except httpx2.HTTPError as exc:
            raise ProviderError(f"Gemini: {type(exc).__name__}") from exc
        if response.status_code >= 400:
            # Never log the key or the document; the status is enough.
            logger.warning("Gemini read_document failed: HTTP %s", response.status_code)
            raise ProviderError(f"Gemini HTTP {response.status_code}")
        reply: dict[str, Any] = {}
        try:
            reply = response.json()
            candidate = reply["candidates"][0]
            text = "".join(str(p.get("text") or "") for p in candidate["content"]["parts"]).strip()
        except (ValueError, KeyError, IndexError, TypeError) as exc:
            blocked = (reply.get("promptFeedback") or {}).get("blockReason")
            raise ProviderError(f"Gemini gave no text (blocked: {blocked})") from exc
        if candidate.get("finishReason") not in (None, "STOP", "MAX_TOKENS") or not text:
            raise ProviderError(f"Gemini could not read it ({candidate.get('finishReason')})")
        return text
