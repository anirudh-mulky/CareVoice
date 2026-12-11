"""Groq (https://console.groq.com/docs) over its OpenAI-compatible chat completions API.

Each AI task asks for JSON matching its Pydantic schema. Groq's strict structured outputs
(constrained decoding) need every property listed as required and no extra properties, so the
schema is converted first: optional fields become nullable, and nulls are dropped again before
Pydantic validates (so the model's own defaults apply). If a model rejects the schema, the call
is retried once in plain JSON mode with the schema in the prompt. Every failure raises
ProviderError, and the rule engine answers instead.
"""

import base64
import json
import logging
from copy import deepcopy
from typing import Any, TypeVar

import httpx2
from pydantic import BaseModel, ValidationError

from app.core.config import Settings
from app.providers.base import READ_DOCUMENT_PROMPT, ProviderError

logger = logging.getLogger("carevoice.providers.groq")
SchemaT = TypeVar("SchemaT", bound=BaseModel)
BASE_URL = "https://api.groq.com/openai/v1"
DEFAULT_MODEL = "openai/gpt-oss-120b"  # production, supports strict structured outputs
# Reads photos of discharge summaries (https://console.groq.com/docs/vision); LLM_VISION_MODEL
# overrides it. gpt-oss itself takes text only.
DEFAULT_VISION_MODEL = "qwen/qwen3.8-27b"
MAX_TOKENS = 8192  # reasoning tokens count too; the task outputs are small JSON objects
# Validation-only keywords: Pydantic checks these after the reply, so the API need not.
DROP_KEYWORDS = {
    "default",
    "title",
    "minimum",
    "maximum",
    "exclusiveMinimum",
    "exclusiveMaximum",
    "minLength",
    "maxLength",
    "minItems",
    "maxItems",
    "pattern",
    "format",
}
JSON_MODE_SUFFIX = """

Reply with one JSON object only, no other text. It must match this JSON schema:
{schema}"""


def _inline(node: Any, defs: dict[str, Any]) -> Any:
    """Replace every $ref with its definition (the task schemas are not recursive)."""
    if isinstance(node, dict):
        if "$ref" in node:
            return _inline(defs[node["$ref"].rsplit("/", 1)[-1]], defs)
        return {k: _inline(v, defs) for k, v in node.items() if k != "$defs"}
    if isinstance(node, list):
        return [_inline(item, defs) for item in node]
    return node


def resolved_schema(schema: type[BaseModel]) -> dict[str, Any]:
    raw = schema.model_json_schema()
    inlined: dict[str, Any] = _inline(raw, raw.get("$defs", {}))
    return inlined


def _allows_null(node: dict[str, Any]) -> bool:
    if node.get("type") == "null":
        return True
    if isinstance(node.get("type"), list) and "null" in node["type"]:
        return True
    return any(_allows_null(branch) for branch in node.get("anyOf", []))


def strict_schema(node: Any) -> Any:
    """A Pydantic JSON schema converted to the shape Groq's strict mode accepts."""
    if isinstance(node, list):
        return [strict_schema(item) for item in node]
    if not isinstance(node, dict):
        return node
    out = {k: strict_schema(v) for k, v in node.items() if k not in DROP_KEYWORDS}
    if node.get("type") == "object" and "properties" in node:
        required = set(node.get("required", []))
        props = {}
        for name, prop in out["properties"].items():
            if name not in required and not _allows_null(prop):
                prop = {"anyOf": [prop, {"type": "null"}]}
            props[name] = prop
        out["properties"] = props
        out["required"] = list(props)
        out["additionalProperties"] = False
    return out


def drop_nulls(value: Any, node: dict[str, Any]) -> Any:
    """Remove the nulls strict mode forced into optional fields, so Pydantic defaults apply."""
    if isinstance(value, list):
        items = node.get("items")
        return [drop_nulls(v, items) for v in value] if isinstance(items, dict) else value
    if not isinstance(value, dict):
        return value
    if "anyOf" in node:  # e.g. an optional nested object: use the object branch
        branch = next((b for b in node["anyOf"] if b.get("type") == "object"), None)
        return drop_nulls(value, branch) if branch else value
    props: dict[str, Any] = node.get("properties", {})
    required = set(node.get("required", []))
    return {
        k: drop_nulls(v, props.get(k, {}))
        for k, v in value.items()
        if not (v is None and k not in required)
    }


class GroqLLM:
    name = "groq"

    def __init__(
        self,
        api_key: str,
        settings: Settings,
        transport: httpx2.AsyncBaseTransport | None = None,
    ) -> None:
        self.model = settings.llm_model or DEFAULT_MODEL
        self.vision_model = settings.llm_vision_model or DEFAULT_VISION_MODEL
        self._api_key = api_key
        self._timeout = settings.provider_timeout_seconds
        self._transport = transport

    def _client(self) -> httpx2.AsyncClient:
        # A fresh connection per call: background jobs each run in their own event loop.
        return httpx2.AsyncClient(
            base_url=BASE_URL,
            headers={"Authorization": f"Bearer {self._api_key}"},
            timeout=self._timeout,
            transport=self._transport,
        )

    def _body(self, prompt: str, response_format: dict[str, Any]) -> dict[str, Any]:
        body: dict[str, Any] = {
            "model": self.model,
            "messages": [{"role": "user", "content": prompt}],
            "response_format": response_format,
            "max_completion_tokens": MAX_TOKENS,
            "temperature": 0,
        }
        if self.model.startswith("openai/gpt-oss"):
            body["reasoning_effort"] = "low"  # keeps the patient's read-back fast
        return body

    async def _post(self, task: str, body: dict[str, Any]) -> httpx2.Response:
        try:
            async with self._client() as http:
                return await http.post("/chat/completions", json=body)
        except httpx2.HTTPError as exc:
            raise ProviderError(f"Groq {task}: {type(exc).__name__}") from exc

    async def json(self, task: str, prompt: str, schema: type[SchemaT]) -> SchemaT:
        original = resolved_schema(schema)
        strict = {
            "type": "json_schema",
            "json_schema": {"name": task, "strict": True, "schema": strict_schema(original)},
        }
        response = await self._post(task, self._body(prompt, strict))
        if response.status_code == 400:
            # The model may not take this schema in strict mode: ask for plain JSON instead.
            logger.info("Groq %s: strict schema refused, retrying in JSON mode", task)
            fallback_prompt = prompt + JSON_MODE_SUFFIX.format(schema=json.dumps(original))
            body = self._body(fallback_prompt, {"type": "json_object"})
            response = await self._post(task, body)
        if response.status_code >= 400:
            try:
                error_type = response.json().get("error", {}).get("type", "")
            except ValueError:
                error_type = ""
            # Never log the key or the patient's words; the status and type are enough.
            logger.warning("Groq %s failed: HTTP %s %s", task, response.status_code, error_type)
            raise ProviderError(f"Groq HTTP {response.status_code} {error_type}".strip())

        try:
            choice = response.json()["choices"][0]
            content = choice["message"]["content"]
        except (ValueError, KeyError, IndexError, TypeError) as exc:
            raise ProviderError("Groq reply had no message") from exc
        if choice.get("finish_reason") == "length" or not content:
            raise ProviderError(f"Groq gave no usable JSON (finish: {choice.get('finish_reason')})")
        try:
            data = drop_nulls(json.loads(content), deepcopy(original))
            return schema.model_validate(data)
        except (ValueError, ValidationError) as exc:
            raise ProviderError(f"Groq JSON did not match the {task} schema") from exc

    async def read_document(self, data: bytes, mime_type: str) -> str:
        """A photo of a printed summary as plain text, read by Groq's vision model."""
        if not mime_type.startswith("image/"):
            raise ProviderError("Groq reads photos only; a scanned PDF needs a photo instead")
        url = f"data:{mime_type};base64,{base64.b64encode(data).decode('ascii')}"
        body: dict[str, Any] = {
            "model": self.vision_model,
            "messages": [
                {
                    "role": "user",
                    "content": [
                        {"type": "text", "text": READ_DOCUMENT_PROMPT},
                        {"type": "image_url", "image_url": {"url": url}},
                    ],
                }
            ],
            "max_completion_tokens": MAX_TOKENS,
            "temperature": 0,
        }
        response = await self._post("read_document", body)
        if response.status_code >= 400:
            logger.warning("Groq read_document failed: HTTP %s", response.status_code)
            raise ProviderError(f"Groq HTTP {response.status_code}")
        try:
            text = str(response.json()["choices"][0]["message"]["content"] or "").strip()
        except (ValueError, KeyError, IndexError, TypeError) as exc:
            raise ProviderError("Groq reply had no message") from exc
        if not text:
            raise ProviderError("Groq could not read the document")
        return text
