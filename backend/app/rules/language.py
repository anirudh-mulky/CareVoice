"""Which language is this text in? By script, because that is reliable.

Kannada, Tamil, Telugu, Malayalam, Gujarati, Gurmukhi (Punjabi), Odia and Ol Chiki
(Santali) each belong to one language, so a sentence mostly in one of them is that language.
Devanagari (Hindi, Marathi, Nepali, ...), the Bengali script (Bengali, Assamese, Manipuri)
and the Arabic script (Urdu, Kashmiri, Sindhi) are shared: there the patient's own setting
is kept when it uses that script, else the script's most common language is suggested.
Latin text could be English or romanised anything, so it says nothing.
"""

import unicodedata

from app.rules.languages import LANGUAGES, base

SCRIPT_RANGES: dict[str, tuple[tuple[int, int], ...]] = {
    "Deva": ((0x0900, 0x097F), (0xA8E0, 0xA8FF)),
    "Beng": ((0x0980, 0x09FF),),
    "Guru": ((0x0A00, 0x0A7F),),
    "Gujr": ((0x0A80, 0x0AFF),),
    "Orya": ((0x0B00, 0x0B7F),),
    "Taml": ((0x0B80, 0x0BFF),),
    "Telu": ((0x0C00, 0x0C7F),),
    "Knda": ((0x0C80, 0x0CFF),),
    "Mlym": ((0x0D00, 0x0D7F),),
    "Arab": ((0x0600, 0x06FF), (0x0750, 0x077F), (0xFB50, 0xFDFF), (0xFE70, 0xFEFF)),
    "Olck": ((0x1C50, 0x1C7F),),
    "Mtei": ((0xABC0, 0xABFF), (0xAAE0, 0xAAFF)),  # Meitei Mayek: Manipuri
}
SCRIPT_NAMES = {
    "Latn": "Latin",
    "Deva": "Devanagari",
    "Beng": "Bengali",
    "Guru": "Gurmukhi",
    "Gujr": "Gujarati",
    "Orya": "Odia",
    "Taml": "Tamil",
    "Telu": "Telugu",
    "Knda": "Kannada",
    "Mlym": "Malayalam",
    "Arab": "Perso-Arabic",
    "Olck": "Ol Chiki",
    "Mtei": "Meitei Mayek",
}
# The language a shared script suggests when the patient's own setting does not use it.
SCRIPT_DEFAULT = {"Deva": "hi", "Beng": "bn", "Arab": "ur", "Mtei": "mni"}
ASSAMESE_LETTERS = frozenset("ৰৱ")  # ra and wa exist only in the Assamese alphabet
SHARE = 0.6  # at least this share of the letters must be in one script


def script_of(ch: str) -> str | None:
    code = ord(ch)
    for script, ranges in SCRIPT_RANGES.items():
        if any(low <= code <= high for low, high in ranges):
            return script
    return None


def languages_using(script: str) -> list[str]:
    out = [c for c, lang in LANGUAGES.items() if lang.script == script]
    if script == "Mtei":
        out.append("mni")
    return out


def detect_script(text: str, current: str | None = None) -> str | None:
    """The language `text` is written in, or None when the script does not say.

    `current` is the patient's setting: kept when it uses the detected script."""
    counts: dict[str, int] = {}
    letters = 0
    for ch in text:
        if not (ch.isalpha() or unicodedata.category(ch) in ("Mn", "Mc")):
            continue
        letters += 1
        script = script_of(ch)
        if script:
            counts[script] = counts.get(script, 0) + 1
    if letters == 0 or not counts:
        return None
    script, top = max(counts.items(), key=lambda kv: kv[1])
    if top / letters < SHARE:
        return None
    langs = languages_using(script)
    if current and base(current) in langs:
        return base(current)
    if script == "Beng" and ASSAMESE_LETTERS & set(text):
        return "as"
    return SCRIPT_DEFAULT.get(script) or (langs[0] if langs else None)
