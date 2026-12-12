"""Provider registry: picks STT, TTS, Translator and LLM implementations from config.

Rules:
- PROVIDER_MODE=demo -> every provider is the keyless demo version.
- PROVIDER_MODE=real -> the named provider, if its key is set and its adapter exists.
  A missing key reports key_not_set and falls back to demo; the app never fails to start.
Real adapters are added to REAL_PROVIDERS (Part 12) without changing any caller.
"""

import logging
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any

from fastapi import Request

from app.core.config import Settings
from app.providers.base import (
    LLM,
    ProviderError,
    ProviderKind,
    ProviderState,
    ProviderStatus,
    STTProvider,
    Translator,
    TTSProvider,
)
from app.providers.bhashini.client import BhashiniClient, BhashiniTranslator
from app.providers.failover import (
    ChainTranslator,
    FailingLLM,
    FailingTranslator,
    FailoverTranslator,
    ToEnglishTranslator,
    simulated,
)
from app.providers.gemini.reader import GeminiReader
from app.providers.llm.anthropic import AnthropicLLM
from app.providers.llm.demo import DemoLLM
from app.providers.llm.groq import GroqLLM
from app.providers.sarvam.client import (
    SarvamClient,
    SarvamSTT,
    SarvamTranslator,
    SarvamTTS,
)
from app.providers.stt.demo import DemoSTT
from app.providers.translate.demo import DemoTranslator
from app.providers.translate.llm import LLMTranslator
from app.providers.tts.demo import DemoTTS

logger = logging.getLogger("carevoice.providers")

# Names that mean "use the keyless version" (browser = speech runs in the patient's browser).
DEMO_NAMES = {"", "demo", "browser", "rules"}

Factory = Callable[[str, Settings], Any]  # (api_key, settings) -> provider instance


@dataclass(frozen=True)
class RealSpec:
    key_setting: str  # Settings attribute holding the API key
    factory: Factory | None = None  # None until the adapter is built (Part 12)


# The built LLM adapters, by LLM_PROVIDER name; both take LLM_API_KEY.
LLM_ADAPTERS: dict[str, Factory] = {
    "anthropic": lambda key, s: AnthropicLLM(key, s),
    "groq": lambda key, s: GroqLLM(key, s),
}


def _bhashini_translator(api_key: str, settings: Settings) -> Any:
    """Bhashini first (free); Sarvam answers when Bhashini fails, if its key is set."""
    if not settings.bhashini_user_id.strip():
        raise ProviderError("BHASHINI_USER_ID is not set")
    bhashini = BhashiniTranslator(
        BhashiniClient(settings.bhashini_user_id.strip(), api_key, settings)
    )
    sarvam_key = _secret(settings, "sarvam_api_key")
    if not sarvam_key:
        return bhashini
    return ChainTranslator(bhashini, SarvamTranslator(SarvamClient(sarvam_key, settings)))


def _llm(api_key: str, settings: Settings) -> Any:
    """The configured LLM adapter, for LLM translation."""
    name = settings.llm_provider.strip().lower()
    if name not in LLM_ADAPTERS:
        raise ProviderError(
            f"LLM translation needs LLM_PROVIDER=anthropic or groq, not {settings.llm_provider!r}"
        )
    return LLM_ADAPTERS[name](api_key, settings)


REAL_PROVIDERS: dict[ProviderKind, dict[str, RealSpec]] = {
    ProviderKind.stt: {
        "sarvam": RealSpec("sarvam_api_key", lambda key, s: SarvamSTT(SarvamClient(key, s))),
        "bhashini": RealSpec("bhashini_api_key"),
    },
    ProviderKind.tts: {
        "sarvam": RealSpec("sarvam_api_key", lambda key, s: SarvamTTS(SarvamClient(key, s))),
        "bhashini": RealSpec("bhashini_api_key"),
    },
    ProviderKind.translator: {
        "sarvam": RealSpec("sarvam_api_key", lambda key, s: SarvamTranslator(SarvamClient(key, s))),
        "bhashini": RealSpec("bhashini_api_key", _bhashini_translator),
        # Translate live texts with the configured LLM (one LLM key is enough).
        "llm": RealSpec("llm_api_key", lambda key, s: LLMTranslator(_llm(key, s))),
    },
    ProviderKind.llm: {
        "anthropic": RealSpec("llm_api_key", LLM_ADAPTERS["anthropic"]),
        "groq": RealSpec("llm_api_key", LLM_ADAPTERS["groq"]),
        "openai": RealSpec("llm_api_key"),
        "gemini": RealSpec("llm_api_key"),
    },
}


def _requested(settings: Settings, kind: ProviderKind) -> str:
    name = {
        ProviderKind.stt: settings.stt_provider,
        ProviderKind.tts: settings.tts_provider,
        ProviderKind.translator: settings.translate_provider,
        ProviderKind.llm: settings.llm_provider,
    }[kind]
    return name.strip().lower()


def _secret(settings: Settings, key_setting: str) -> str:
    value = getattr(settings, key_setting)
    return str(value.get_secret_value() if hasattr(value, "get_secret_value") else value)


class ProviderRegistry:
    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        self._demo: dict[ProviderKind, Any] = {
            ProviderKind.stt: DemoSTT(),
            ProviderKind.tts: DemoTTS(),
            ProviderKind.translator: DemoTranslator(),
            ProviderKind.llm: DemoLLM(),
        }
        self._active: dict[ProviderKind, Any] = {}
        self._status: dict[ProviderKind, ProviderStatus] = {}
        for kind in ProviderKind:
            self._active[kind], self._status[kind] = self._resolve(kind)
        self._simulate_failures(simulated(settings.simulate_failures))
        # Photos of discharge summaries: Gemini first when its key is set (real mode only).
        gemini_key = _secret(settings, "gemini_api_key")
        self.photo_reader: Any = (
            GeminiReader(gemini_key, settings)
            if settings.provider_mode != "demo" and gemini_key
            else None
        )
        # Translation fails over to the phrasebook, then keeps the original wording.
        self._active[ProviderKind.translator] = FailoverTranslator(
            self._active[ProviderKind.translator], self._demo[ProviderKind.translator]
        )
        # With a real LLM, what the patient said reaches the doctor through the LLM.
        llm_is_real = self._status[ProviderKind.llm].mode == "real"
        translator_is_llm = isinstance(self._active[ProviderKind.translator].primary, LLMTranslator)
        if llm_is_real and settings.translate_to_english_with_llm and not translator_is_llm:
            self._active[ProviderKind.translator] = ToEnglishTranslator(
                LLMTranslator(self._active[ProviderKind.llm]),
                self._active[ProviderKind.translator],
            )

    def _simulate_failures(self, names: frozenset[str]) -> None:
        fakes: dict[str, tuple[ProviderKind, FailingLLM | FailingTranslator]] = {
            "llm": (ProviderKind.llm, FailingLLM()),
            "translate": (ProviderKind.translator, FailingTranslator()),
        }
        for name in names:
            kind, fake = fakes[name]
            logger.warning("SIMULATE_FAILURES: %s provider will fail on every call", kind)
            self._active[kind] = fake
            self._status[kind] = self._status[kind].model_copy(
                update={"active": fake.name, "detail": "Simulated failure (SIMULATE_FAILURES)"}
            )

    def _resolve(self, kind: ProviderKind) -> tuple[Any, ProviderStatus]:
        requested = _requested(self.settings, kind)
        demo = self._demo[kind]

        def fallback(state: ProviderState, detail: str) -> tuple[Any, ProviderStatus]:
            if state is not ProviderState.ok:
                logger.warning("%s provider %r: %s", kind, requested, detail)
            status = ProviderStatus(
                kind=kind,
                requested=requested or "demo",
                active=demo.name,
                mode="demo",
                status=state,
                detail=detail,
            )
            return demo, status

        if self.settings.provider_mode == "demo" or requested in DEMO_NAMES:
            return fallback(ProviderState.ok, "Demo mode")

        spec = REAL_PROVIDERS[kind].get(requested)
        if spec is None:
            return fallback(ProviderState.unknown_provider, "Unknown provider")
        api_key = _secret(self.settings, spec.key_setting)
        if not api_key:
            return fallback(ProviderState.key_not_set, "Key not set, using demo mode")
        if spec.factory is None:
            return fallback(ProviderState.not_built, "Adapter not built yet, using demo mode")

        try:
            provider = spec.factory(api_key, self.settings)
        except Exception as exc:  # noqa: BLE001 - a broken setup must never stop the app
            return fallback(ProviderState.not_built, f"Could not start: {exc}")
        return provider, ProviderStatus(
            kind=kind,
            requested=requested,
            active=requested,
            mode="real",
            status=ProviderState.ok,
        )

    @property
    def stt(self) -> STTProvider:
        provider: STTProvider = self._active[ProviderKind.stt]
        return provider

    @property
    def tts(self) -> TTSProvider:
        provider: TTSProvider = self._active[ProviderKind.tts]
        return provider

    @property
    def translator(self) -> Translator:
        provider: Translator = self._active[ProviderKind.translator]
        return provider

    @property
    def llm(self) -> LLM:
        provider: LLM = self._active[ProviderKind.llm]
        return provider

    @property
    def demo_llm(self) -> DemoLLM:
        """The rule engine, also the fallback when a real LLM fails or returns bad JSON."""
        llm: DemoLLM = self._demo[ProviderKind.llm]
        return llm

    @property
    def demo_translator(self) -> DemoTranslator:
        translator: DemoTranslator = self._demo[ProviderKind.translator]
        return translator

    def statuses(self) -> list[ProviderStatus]:
        return [self._status[kind] for kind in ProviderKind]

    @property
    def any_key_missing(self) -> bool:
        return any(s.status is ProviderState.key_not_set for s in self._status.values())


def get_providers(request: Request) -> ProviderRegistry:
    """FastAPI dependency."""
    registry: ProviderRegistry = request.app.state.providers
    return registry
