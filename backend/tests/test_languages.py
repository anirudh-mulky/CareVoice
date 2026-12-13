"""Every language CareVoice offers says everything a patient may hear, in its own words.

A missing phrase would fall back to English without anyone noticing, so each phrase file
must hold every key for every language, with the same {placeholders} as the English.
"""

import json
import re
from pathlib import Path

import pytest
import yaml

from app.rules.languages import LANGUAGES, MAYURA, has_voice, is_supported, sarvam_code

APP = Path(__file__).parents[1] / "app"
FRONTEND = Path(__file__).parents[2] / "frontend" / "src"
PLACEHOLDER = re.compile(r"\{(\w+)\}")

KEYED = [
    "modules/delivery/card_phrases.yaml",
    "modules/outcomes/phrases.yaml",
    "modules/reports/phrases.yaml",
    "modules/teachback/phrases.yaml",
]


def load(path: str) -> object:
    text = (APP / path).read_text("utf-8")
    return json.loads(text) if path.endswith(".json") else yaml.safe_load(text)


def holes(text: str) -> set[str]:
    return set(PLACEHOLDER.findall(text))


@pytest.mark.parametrize("path", KEYED)
def test_every_phrase_file_speaks_every_language(path: str) -> None:
    data = load(path)
    assert isinstance(data, dict)
    assert set(data) == set(LANGUAGES), path
    for code, table in data.items():
        assert set(table) == set(data["en"]), (path, code)
        for key, text in table.items():
            assert str(text).strip() or key == "joiner", (path, code, key)
            assert holes(str(text)) == holes(str(data["en"][key])), (path, code, key)


def test_every_quick_reply_and_dose_reminder_is_in_every_language() -> None:
    replies = load("modules/outcomes/quick_replies.yaml")
    assert isinstance(replies, list)
    for reply in replies:
        assert set(reply) - {"id"} == set(LANGUAGES), reply["id"]
    doses = load("modules/reminders/data/dose_phrases.yaml")
    assert isinstance(doses, dict)
    assert set(doses["phrases"]) == set(LANGUAGES)
    assert all("{items}" in text for text in doses["phrases"].values())
    for unit, words in doses["units"].items():
        assert set(words) == set(LANGUAGES) - {"en"}, unit


def test_the_fixed_lines_every_patient_may_hear_are_in_every_language() -> None:
    phrases = load("providers/translate/demo_phrases.json")
    assert isinstance(phrases, dict)
    for phrase_id in (
        "visit_today",
        "not_heard",
        "is_that_right",
        "sent_to_doctor",
        "not_a_doctor",
    ):
        assert set(phrases[phrase_id]) == set(LANGUAGES), phrase_id


def test_the_frontend_offers_the_same_languages() -> None:
    """frontend/src/shared/languages.ts mirrors app/rules/languages.py, and each language
    has its UI strings."""
    source = (FRONTEND / "shared" / "languages.ts").read_text("utf-8")
    block = source.split("export const LANGUAGES = {", 1)[1].split("} as const", 1)[0]
    codes = re.findall(r"^\s{2}(\w+): \{", block, re.M)
    assert codes == list(LANGUAGES)
    for code, lang in LANGUAGES.items():
        line = next(row for row in block.splitlines() if row.strip().startswith(f"{code}:"))
        assert f"voice: {'true' if lang.voice else 'false'}" in line, code
        assert ("rtl: true" in line) == lang.rtl, code
        assert (FRONTEND / "i18n" / f"{code}.json").exists(), code


def test_codes_and_voices() -> None:
    assert len(LANGUAGES) == 23  # English and India's 22 scheduled languages
    assert sarvam_code("or") == "od-IN" and sarvam_code("kok") == "kok-IN"
    assert is_supported("sat-IN") and is_supported("od") and not is_supported("xx")
    assert has_voice("te") and not has_voice("ur")
    # Read aloud by a voice that shares the script; Urdu, Kashmiri, Sindhi, Santali by none.
    assert has_voice("mai") and has_voice("as") and has_voice("ne")
    readers = {c: lang.reader for c, lang in LANGUAGES.items() if lang.reader}
    assert set(readers.values()) <= MAYURA
    assert all(LANGUAGES[r].script == LANGUAGES[c].script for c, r in readers.items())
    assert not any(has_voice(c) for c in ("ur", "ks", "sd", "sat"))
    assert {c for c, lang in LANGUAGES.items() if lang.voice} == MAYURA
    assert len(MAYURA) == 11
