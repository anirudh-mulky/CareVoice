"""Provider failover and demo fault injection.

- FailoverTranslator: primary -> demo phrasebook -> the original text. Translation never
  crashes a request; when unsure the English (or original) wording is kept. The primary's
  answers are remembered (bounded, in memory), so a screen that refreshes does not send the
  same line to the provider again. Fallback answers are never remembered.
- SIMULATE_FAILURES (comma list, e.g. "llm,translate"): makes the named provider fail on
  every call, so the error-handling paths can be shown on demand. Empty in production.
"""

import logging
from collections import OrderedDict
from typing import TypeVar

from pydantic import BaseModel

from app.providers.base import ProviderError, Translator

logger = logging.getLogger("carevoice.providers")
SchemaT = TypeVar("SchemaT", bound=BaseModel)
SIMULATABLE = frozenset({"llm", "translate"})
TRANSLATION_CACHE_SIZE = 4000  # remembered (text, src, dst) answers per process


class FailingLLM:
    """Always fails, like a real LLM that is down or returning broken JSON."""

    name = "simulated-failure"

    async def json(self, task: str, prompt: str, schema: type[SchemaT]) -> SchemaT:
        raise ProviderError("Simulated LLM failure")


class FailingTranslator:
    name = "simulated-failure"

    async def translate(self, text: str, src: str, dst: str) -> str:
        raise ProviderError("Simulated translator failure")


class FailoverTranslator:
    """Try the primary, then the demo phrasebook, then keep the text as it is."""

    def __init__(
        self, primary: Translator, fallback: Translator, cache_size: int = TRANSLATION_CACHE_SIZE
    ) -> None:
        self.primary = primary
        self.fallback = fallback
        self.name = getattr(primary, "name", "translator")
        self._cache: OrderedDict[tuple[str, str, str], str] = OrderedDict()
        self._cache_size = cache_size

    async def translate(self, text: str, src: str, dst: str) -> str:
        key = (text, src, dst)
        if key in self._cache:
            self._cache.move_to_end(key)
            return self._cache[key]
        try:
            out = await self.primary.translate(text, src, dst)
        except Exception as exc:  # noqa: BLE001 - fall through to the phrasebook
            logger.warning("translator %s failed: %s", getattr(self.primary, "name", "?"), exc)
        else:
            self._remember(key, out)
            return out
        try:
            return await self.fallback.translate(text, src, dst)
        except Exception as exc:  # noqa: BLE001 - keep the original wording
            logger.warning("translator %s failed: %s", getattr(self.fallback, "name", "?"), exc)
        return text

    def _remember(self, key: tuple[str, str, str], value: str) -> None:
        if self._cache_size <= 0:
            return
        self._cache[key] = value
        if len(self._cache) > self._cache_size:
            self._cache.popitem(last=False)


class ChainTranslator:
    """Try each translator in order; the first answer wins. If all fail, the last error is
    raised, so FailoverTranslator can still fall back to the phrasebook."""

    def __init__(self, *translators: Translator) -> None:
        self.translators = translators
        self.name = getattr(translators[0], "name", "translator")

    async def translate(self, text: str, src: str, dst: str) -> str:
        error: Exception = ProviderError("no translator")
        for provider in self.translators:
            try:
                return await provider.translate(text, src, dst)
            except Exception as exc:  # noqa: BLE001 - try the next one
                logger.warning("translator %s failed: %s", getattr(provider, "name", "?"), exc)
                error = exc
        raise error


class ToEnglishTranslator:
    """Translations into English (what the doctor reads) try `to_english` first.

    The LLM keeps symptom words exact ("itching" stays itching) better than a general
    translation model; if it fails, the usual translator chain answers.
    """

    def __init__(self, to_english: Translator, default: Translator) -> None:
        self.to_english = to_english
        self.default = default
        self.name = getattr(default, "name", "translator")

    async def translate(self, text: str, src: str, dst: str) -> str:
        if dst.split("-")[0] == "en" and src.split("-")[0] != "en":
            try:
                return await self.to_english.translate(text, src, dst)
            except Exception as exc:  # noqa: BLE001 - fall back to the usual chain
                logger.warning("to-English translator failed: %s", exc)
        return await self.default.translate(text, src, dst)


def simulated(raw: str) -> frozenset[str]:
    names = {n.strip().lower() for n in raw.split(",") if n.strip()}
    unknown = names - SIMULATABLE
    if unknown:
        logger.warning("SIMULATE_FAILURES: ignoring unknown names %s", sorted(unknown))
    return frozenset(names & SIMULATABLE)
