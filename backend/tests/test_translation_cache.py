"""The translator remembers real answers, so refreshing screens do not call the provider again."""

import asyncio

import pytest

from app.modules.delivery.service import translate_extras
from app.providers.base import ProviderError
from app.providers.failover import FailoverTranslator


class CountingTranslator:
    name = "counting"

    def __init__(self, fail: bool = False, delay: float = 0.0) -> None:
        self.calls = 0
        self.fail = fail
        self.delay = delay
        self.in_flight = 0
        self.max_in_flight = 0

    async def translate(self, text: str, src: str, dst: str) -> str:
        self.calls += 1
        self.in_flight += 1
        self.max_in_flight = max(self.max_in_flight, self.in_flight)
        try:
            if self.delay:
                await asyncio.sleep(self.delay)
            if self.fail:
                raise ProviderError("down")
            return f"[{dst}] {text}"
        finally:
            self.in_flight -= 1


class Registry:
    def __init__(self, translator: FailoverTranslator) -> None:
        self.translator = translator


@pytest.mark.anyio
async def test_same_line_is_translated_once() -> None:
    primary = CountingTranslator()
    t = FailoverTranslator(primary, CountingTranslator())
    assert await t.translate("Rest", "en", "hi") == "[hi] Rest"
    assert await t.translate("Rest", "en", "hi") == "[hi] Rest"
    assert primary.calls == 1
    # Another language or another line is a new call.
    await t.translate("Rest", "en", "ta")
    await t.translate("Walk", "en", "hi")
    assert primary.calls == 3


@pytest.mark.anyio
async def test_failures_are_not_remembered() -> None:
    primary = CountingTranslator(fail=True)
    fallback = CountingTranslator(fail=True)
    t = FailoverTranslator(primary, fallback)
    assert await t.translate("Rest", "en", "hi") == "Rest"  # original wording kept
    primary.fail = False
    assert await t.translate("Rest", "en", "hi") == "[hi] Rest"
    assert primary.calls == 2


@pytest.mark.anyio
async def test_fallback_answers_are_not_remembered() -> None:
    primary = CountingTranslator(fail=True)
    fallback = CountingTranslator()
    t = FailoverTranslator(primary, fallback)
    assert await t.translate("Rest", "en", "hi") == "[hi] Rest"
    await t.translate("Rest", "en", "hi")
    assert primary.calls == 2  # the real provider is tried again


@pytest.mark.anyio
async def test_cache_is_bounded() -> None:
    primary = CountingTranslator()
    t = FailoverTranslator(primary, CountingTranslator(), cache_size=2)
    for text in ("a", "b", "c"):
        await t.translate(text, "en", "hi")
    await t.translate("a", "en", "hi")  # pushed out by "c"
    assert primary.calls == 4


@pytest.mark.anyio
async def test_extras_are_translated_together_and_cached() -> None:
    primary = CountingTranslator(delay=0.01)
    registry = Registry(FailoverTranslator(primary, CountingTranslator()))
    extras = ["Rest", "Walk daily", "No lifting"]
    out = await translate_extras(registry, extras, "hi")  # type: ignore[arg-type]
    assert out == {e: f"[hi] {e}" for e in extras}
    assert primary.max_in_flight == 3  # sent at the same time, not one by one
    await translate_extras(registry, extras, "hi")  # type: ignore[arg-type]
    assert primary.calls == 3  # the refresh made no new calls


@pytest.mark.anyio
async def test_extras_in_english_need_no_translator() -> None:
    primary = CountingTranslator()
    registry = Registry(FailoverTranslator(primary, CountingTranslator()))
    assert await translate_extras(registry, ["Rest"], "en") == {}  # type: ignore[arg-type]
    assert primary.calls == 0
