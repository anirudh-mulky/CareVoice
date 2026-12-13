"""Application settings.

Every value has a safe default so the app starts with no .env file and no keys.
A missing key never crashes the app: the provider registry falls back to demo mode.
"""

from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict

# backend/ locally, /app inside the Docker image.
BACKEND_DIR = Path(__file__).resolve().parents[2]

ALL_MODULES = (
    "templates",
    "discharges",
    "delivery",
    "teachback",
    "reports",
    "outcomes",
    "records",
    "patient_login",
    "reminders",
    "timeline",
    "voice",
    "org",
    "capture",
    "demo",
)


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    app_name: str = "CareVoice"
    version: str = "0.1.0"
    port: int = 3000

    # demo = no keys; real = use the providers below (falls back to demo per missing key)
    provider_mode: Literal["demo", "real"] = "demo"

    # Storage. In Docker the default resolves to sqlite:////app/data/carevoice.db.
    database_url: str = f"sqlite:///{BACKEND_DIR / 'data' / 'carevoice.db'}"
    media_dir: Path = BACKEND_DIR / "data" / "media"  # report audio; on the Docker volume
    s3_bucket: str = ""
    # Page photos of case sheets: local = this volume (MEDIA_DIR/uploads); s3 = a bucket
    # (Backblaze B2, not built yet). Photos are deleted this many days after approval.
    document_store: Literal["local", "s3"] = "local"
    document_retention_days: int = 30
    upload_max_pages: int = 15
    upload_max_page_bytes: int = 10_000_000
    s3_endpoint: str = ""
    s3_region: str = ""
    s3_key_id: str = ""
    s3_secret: SecretStr = SecretStr("")
    static_dir: Path = BACKEND_DIR / "static"

    # Providers (Part 2 wires these into the registry)
    stt_provider: str = "browser"
    tts_provider: str = "browser"
    translate_provider: str = "browser"
    sarvam_api_key: SecretStr = SecretStr("")
    bhashini_api_key: SecretStr = SecretStr("")  # ULCA API key (free, bhashini.gov.in)
    bhashini_user_id: str = ""  # ULCA user ID, from the same profile page as the key
    # Which Bhashini pipeline picks the models: MeitY's public one by default.
    bhashini_pipeline_id: str = "64392f96daac500b55c543cd"
    llm_provider: str = ""
    llm_model: str = ""
    llm_api_key: SecretStr = SecretStr("")
    # The model that reads a photo of a discharge summary. Empty = the provider's default
    # (groq: qwen/qwen3.8-27b; anthropic: LLM_MODEL, which reads images and PDFs itself).
    llm_vision_model: str = ""
    # Reads photos of discharge summaries first, when set (the LLM's own vision model is the
    # backup). Free tier: Google may use what is sent, so only demo summaries; real patients
    # need a paid (billing-enabled) key. https://aistudio.google.com/apikey
    gemini_api_key: SecretStr = SecretStr("")
    gemini_vision_model: str = "gemini-3.8-flash"
    # Gemini thinks before it answers; "low" reads a summary in ~25 s instead of ~40 s.
    # Empty = the model's default. ("minimal" is refused by gemini-3.8-flash.)
    gemini_thinking_level: str = "low"
    gemini_timeout_seconds: float = 60.0  # reading a photo takes longer than other calls
    # Real providers (Part 12). Keys come only from the environment, never from the repo.
    sarvam_stt_model: str = "saaras:v4"
    sarvam_tts_model: str = "bulbul:v3"
    sarvam_tts_speaker: str = "shubh"  # must be a bulbul:v3 speaker
    sarvam_translate_model: str = "mayura:v1"  # English <-> the 10 languages it knows
    sarvam_translate_wide_model: str = "sarvam-translate:v1"  # every other language
    provider_timeout_seconds: float = 20.0
    # Translate the patient's words into English with the real LLM (keeps symptoms exact).
    translate_to_english_with_llm: bool = True

    frontend_origin: str = "http://localhost:5173"
    # The hospital's number on every "Call hospital" button and in ward escalations. Empty
    # means no number: the button is hidden. The demo deploy shows it labelled "demo number".
    hospital_phone: str = ""
    # Demo-only endpoints: demo doctor sign-in, Reset demo, Simulate next day, demo patient links.
    # Off unless asked for: local dev (docker-compose.yml, Makefile) and the demo deploy turn
    # them on with DEMO_ENDPOINTS=true. Never on a deploy that holds real patients.
    demo_endpoints: bool = False
    # Patients sign in with their phone and a one-time code. No SMS channel is built yet, so
    # this works only with DEMO_ENDPOINTS on, where every code is this one.
    demo_patient_otp: str = "123456"
    # Doctors may create their own account. Off by default: accounts come from the
    # create_doctor command (python -m app.create_doctor). Local dev turns it on.
    allow_staff_signup: bool = False
    # The hospital's first admin (group admin), created at start-up when no account has this
    # email: the way into a real deploy, where nobody signs themselves up. Set both in the
    # host's variables (Railway: Variables), deploy, sign in, then invite everyone from Staff.
    # Changing them later never touches an existing account; its owner changes the password
    # from My profile. Empty: no admin is created (the create_doctor command still works).
    admin_email: str = ""
    admin_password: SecretStr = SecretStr("")
    admin_name: str = "Hospital admin"
    # Used only when the first admin creates the hospital (the database has none yet).
    hospital_name: str = "Hospital"
    hospital_city: str = ""
    # The password every made-up staff member of the demo hospital signs in with (by work
    # email or employee ID). Set on start for any of them without a password yet, so an
    # already-filled database gets it too; someone who changed theirs keeps it. Needs 10+
    # characters. Works without DEMO_ENDPOINTS (real sign-in, no "Try as"). Never set it on a
    # deploy with real patients. Empty: the made-up staff cannot sign in.
    demo_staff_password: SecretStr = SecretStr("")
    # Proxies in front of the app that append to X-Forwarded-For (Railway: 1; none: 0). The
    # rate limiter takes the caller's address that many places from the header's right end.
    trusted_proxy_hops: int = 1
    # Rate limits per client (calls per minute); 0 turns a limit off.
    voice_rate_per_minute: int = 20
    seed_on_startup: bool = True

    # "all" or a comma-separated list, e.g. "templates,discharges,demo".
    enabled_modules: str = "all"
    # Delivery channels, comma-separated: in_app, webpush; whatsapp, sms, ivr later.
    enabled_channels: str = "in_app"
    # Web push (reminders on the patient's phone). Generate a pair once with
    # `python -m app.gen_vapid`; keys go only in the host's variables. Empty = web push off.
    vapid_public_key: str = ""
    vapid_private_key: SecretStr = SecretStr("")
    vapid_subject: str = "mailto:admin@example.org"
    # SMS to the ward phone when an alert waits too long. Empty provider = only logged.
    # "twilio": set SMS_ACCOUNT_SID, SMS_AUTH_TOKEN and SMS_FROM (keys only in the host's vars).
    sms_provider: str = ""
    sms_account_sid: str = ""
    sms_auth_token: SecretStr = SecretStr("")
    sms_from: str = ""

    # Consent the doctor reads out at discharge; bump the version when the wording changes.
    consent_version: str = "2026-12-v1"
    # Report recordings are deleted this many days after the care episode closes (text is kept).
    audio_retention_days: int = 90
    # Days after the follow-up visit before the dashboard asks the doctor to close the episode.
    close_prompt_days_after_follow_up: int = 3
    retention_tick_seconds: int = 6 * 3600  # how often old recordings are purged; 0 = off

    # Clinical tuning lives in config so doctors can adjust it without code changes.
    teachback_pass_threshold: float = 0.75
    teachback_max_tries: int = 2
    stt_confidence_alert_threshold: float = 0.6
    report_audio_max_bytes: int = 2_000_000  # 60 s of opus is ~0.5 MB
    # Reminders: template times are hospital-local (India: UTC+5:30, no daylight saving).
    hospital_utc_offset_minutes: int = 330
    reminder_tick_seconds: int = 60  # how often due reminders are sent; 0 turns the loop off
    # Alerts nobody opens: tell the other doctors after this long, then the ward phone.
    alert_escalate_after_minutes: int = 30
    alert_ward_after_minutes: int = 60
    escalation_tick_seconds: int = 60  # how often open alerts are checked; 0 turns it off
    # Demo/QA only: make providers fail on purpose ("llm", "translate") to show the fallbacks.
    simulate_failures: str = ""

    @property
    def module_names(self) -> list[str]:
        raw = self.enabled_modules.strip()
        if raw.lower() == "all":
            return list(ALL_MODULES)
        return [name.strip() for name in raw.split(",") if name.strip()]

    @property
    def channel_names(self) -> list[str]:
        return [n.strip().lower() for n in self.enabled_channels.split(",") if n.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
