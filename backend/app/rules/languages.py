"""Every language CareVoice offers: English and India's 22 scheduled languages.

What each one can do depends on the provider (Sarvam, https://docs.sarvam.ai):
- speech-to-text (saaras:v4) and translation (sarvam-translate:v1) cover all 23;
- the voice (bulbul:v3) and the colloquial translator (mayura:v1) cover only 11. A language
  written in the same script as one of them is read aloud by that voice (`reader`): Maithili
  in the Hindi voice, Assamese in the Bengali voice. Phones rarely have a voice of their own
  for these, so without this the patient heard nothing. The rest (Urdu, Kashmiri, Sindhi,
  Santali: scripts no Sarvam voice reads) use the phone's own voice where it has one.

`keywords` says whether the language has its own red-flag word list in
app/rules/lexicons/<code>.yaml. Without one, a red flag is caught from Sarvam's English
translation (real mode only), and the language adds nothing to the shared negation words,
so a shaky word list can never hide a red flag in another language.

The frontend mirrors this list in frontend/src/shared/languages.ts; a test keeps them equal.
"""

from dataclasses import dataclass


@dataclass(frozen=True)
class Language:
    code: str  # our code: ISO 639-1 where there is one, else 639-2/3 ("kok", "sat")
    name: str  # English name, for staff screens and the LLM prompts
    script: str  # ISO 15924 script the app writes it in
    sarvam: str  # Sarvam's BCP-47 code (Odia is "od-IN" there, "or" here)
    voice: bool  # Sarvam bulbul:v3 can speak it
    keywords: bool  # has its own red-flag lexicon
    rtl: bool = False
    reader: str | None = None  # no voice of its own: this voiced language's voice reads it


def _lang(
    code: str,
    name: str,
    script: str,
    *,
    voice: bool,
    keywords: bool,
    sarvam: str | None = None,
    rtl: bool = False,
    reader: str | None = None,
) -> Language:
    return Language(code, name, script, sarvam or f"{code}-IN", voice, keywords, rtl, reader)


LANGUAGES: dict[str, Language] = {
    lang.code: lang
    for lang in (
        _lang("en", "English", "Latn", voice=True, keywords=True),
        # Spoken by Sarvam, with a full red-flag lexicon.
        _lang("hi", "Hindi", "Deva", voice=True, keywords=True),
        _lang("bn", "Bengali", "Beng", voice=True, keywords=True),
        _lang("te", "Telugu", "Telu", voice=True, keywords=True),
        _lang("mr", "Marathi", "Deva", voice=True, keywords=True),
        _lang("ta", "Tamil", "Taml", voice=True, keywords=True),
        _lang("gu", "Gujarati", "Gujr", voice=True, keywords=True),
        _lang("kn", "Kannada", "Knda", voice=True, keywords=True),
        _lang("ml", "Malayalam", "Mlym", voice=True, keywords=True),
        _lang("or", "Odia", "Orya", voice=True, keywords=True, sarvam="od-IN"),
        _lang("pa", "Punjabi", "Guru", voice=True, keywords=True),
        # Heard and translated by Sarvam, not spoken; red flags via the English translation.
        _lang("ur", "Urdu", "Arab", voice=False, keywords=False, rtl=True),
        _lang("as", "Assamese", "Beng", voice=False, keywords=False, reader="bn"),
        _lang("mai", "Maithili", "Deva", voice=False, keywords=False, reader="hi"),
        _lang("sat", "Santali", "Olck", voice=False, keywords=False),
        _lang("ks", "Kashmiri", "Arab", voice=False, keywords=False, rtl=True),
        _lang("ne", "Nepali", "Deva", voice=False, keywords=False, reader="hi"),
        _lang("sd", "Sindhi", "Arab", voice=False, keywords=False, rtl=True),
        _lang("doi", "Dogri", "Deva", voice=False, keywords=False, reader="hi"),
        _lang("kok", "Konkani", "Deva", voice=False, keywords=False, reader="mr"),
        _lang("mni", "Manipuri", "Beng", voice=False, keywords=False, reader="bn"),
        _lang("brx", "Bodo", "Deva", voice=False, keywords=False, reader="hi"),
        _lang("sa", "Sanskrit", "Deva", voice=False, keywords=False, reader="hi"),
    )
}

# mayura:v1 translates English <-> these colloquially (code-mixed speech as people talk);
# any other pair goes to sarvam-translate:v1.
MAYURA = frozenset(code for code, lang in LANGUAGES.items() if lang.voice)


def base(code: str) -> str:
    """'kn-IN' -> 'kn'; Sarvam's 'od' -> 'or'."""
    out = code.split("-")[0].lower()
    return "or" if out == "od" else out


def is_supported(code: str | None) -> bool:
    return bool(code) and base(str(code)) in LANGUAGES


def sarvam_code(code: str) -> str:
    lang = LANGUAGES.get(base(code))
    return lang.sarvam if lang else f"{base(code)}-IN"


def has_voice(code: str) -> bool:
    """Sarvam can read it aloud: in its own voice, or in the voice of a language that shares
    its script (see `reader`)."""
    lang = LANGUAGES.get(base(code))
    return bool(lang and (lang.voice or lang.reader))


def voice_code(code: str) -> str:
    """The Sarvam language code whose voice reads `code` aloud: 'mai' -> 'hi-IN'."""
    lang = LANGUAGES.get(base(code))
    return sarvam_code(lang.reader if lang and lang.reader else code)


def names_for_prompt() -> str:
    """'en (English), hi (Hindi), ...' for an LLM prompt that must return a code."""
    return ", ".join(f"{c} ({lang.name})" for c, lang in LANGUAGES.items())
