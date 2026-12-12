"""Dictated medicines: parse them, check their names, and read their frequency.

"Timolol 1 drop twice daily for 2 weeks" -> {name: Timolol, dose: 1 drop, frequency: twice
daily, duration_days: 14}. A name not on the hospital's list is flagged with the closest known
name ("Timolo's" -> "Did you mean Timolol?") and blocks approval until the doctor fixes it or
confirms it. Doses are never guessed.
"""

import difflib
import re
from functools import lru_cache
from pathlib import Path
from typing import Any

import yaml

from app.rules.text import normalise

AS_NEEDED = re.compile(r"\b(when|if|as)\s+(needed|required|in pain)|\bup to\b|\bsos\b|\bprn\b")
_COUNT = r"(\d+|once|twice|thrice|one|two|three|four|five|six)"
TIMES_A_DAY = re.compile(
    rf"\b{_COUNT}\s*(?:x|times?)?\s*(?:(?:a|per|each)\s*day|daily)\b|\b(once|twice|thrice)\b"
)
WORDS = {"once": 1, "twice": 2, "thrice": 3, "one": 1, "two": 2, "three": 3, "four": 4}
WORDS |= {"five": 5, "six": 6}
SLOTS = {
    1: ["08:00"],
    2: ["08:00", "20:00"],
    3: ["08:00", "14:00", "20:00"],
    4: ["08:00", "12:00", "16:00", "20:00"],
    5: ["07:00", "10:00", "13:00", "16:00", "19:00"],
    6: ["06:00", "09:00", "12:00", "15:00", "18:00", "21:00"],
}
EVERY_HOURS = re.compile(r"\bevery\s+(\d+)\s*hours?\b")
NIGHT = re.compile(r"\b(at night|bedtime|before (?:bed|sleep)|nightly|hs)\b")
MORNING = re.compile(r"\b(every morning|in the morning)\b")
DAILY = re.compile(r"\b(daily|every day|od)\b")
WEEKLY = re.compile(r"\b(every week|weekly|once a week)\b")
CODES = {"bd": 2, "bid": 2, "tds": 3, "tid": 3, "qid": 4}


def times_for(frequency: str) -> tuple[list[str], int] | None:
    """(clock times, every N days) for a frequency, or None when it is not scheduled."""
    text = normalise(frequency)
    if AS_NEEDED.search(text):
        return None
    if WEEKLY.search(text):
        return ["08:00"], 7
    if match := TIMES_A_DAY.search(text):
        raw = match.group(1) or match.group(2)
        count = WORDS.get(raw) or int(raw)
        return (SLOTS[count], 1) if count in SLOTS else None
    if match := EVERY_HOURS.search(text):
        hours = int(match.group(1))
        count = 24 // hours if hours and 24 % hours == 0 else 0
        return (SLOTS[count], 1) if count in SLOTS else None
    for code, count in CODES.items():
        if re.search(rf"\b{code}\b", text):
            return SLOTS[count], 1
    if NIGHT.search(text):
        return ["21:00"], 1
    if MORNING.search(text) or DAILY.search(text):
        return ["08:00"], 1
    return None


_DOSE = re.compile(
    r"\b(?:\d+(?:\.\d+)?|one|two|three|four|half|a)\s*"
    r"(?:mg|ml|mcg|g|units?|iu|drops?|tablets?|tabs?|capsules?|caps?|puffs?|teaspoons?|spoons?)(?!\w)"
)
_FREQ = re.compile(
    r"(?:\b(?:\d+|once|twice|thrice|one|two|three|four|five|six)\s*(?:x|times?)?"
    r"\s*(?:(?:a|per|each)\s*day|daily))"
    r"|\bevery\s+\d+\s*hours?\b|\bevery (?:week|day|morning|night)\b|\bweekly\b"
    r"|\b(?:once|twice|thrice)\b|\b(?:bd|bid|tds|tid|qid|od|hs)\b|\bat night\b|\bdaily\b"
    r"|\b(?:when|if|as) (?:needed|required|in pain)\b"
)
_DURATION = re.compile(r"\bfor\s+(\d+|one|two|three|four|six)\s*(days?|weeks?|months?)\b")
_FILLER = re.compile(r"\b(add|start|give|use|put|apply|take|and|also|then|of|the|plus)\b")
# When and where, not what: "after food", "in the right eye" stay out of the medicine's name.
_WHEN = re.compile(
    r"\b(?:after|before|with) (?:food|meals?)\b|\bon an? empty stomach\b|\bempty stomach\b"
    r"|\bin (?:the )?(?:right|left|both|operated) eyes?\b|\byour usual medicine\b"
)
_FORMS = re.compile(r"\b(eye|ear|nasal)?\s*(drops?|tablets?|tabs?|capsules?|syrup|ointment|gel)\b")


@lru_cache
def known_names() -> list[str]:
    data: dict[str, Any] = yaml.safe_load(
        (Path(__file__).with_name("data") / "medicines.yaml").read_text(encoding="utf-8")
    )
    return [str(n).lower() for n in data["names"]]


def parse(text: str) -> dict[str, Any] | None:
    """A dictated medicine line as name, dose, frequency, duration_days; None if no dose."""
    work = normalise(text)
    dose = _DOSE.search(work)
    if dose is None:
        return None
    freq = _FREQ.search(work)
    duration = _DURATION.search(work)
    days: int | None = None
    if duration:
        raw = duration.group(1)
        n = WORDS.get(raw) or int(raw)
        unit = duration.group(2)
        days = n * (30 if unit.startswith("month") else 7 if unit.startswith("week") else 1)
    name = work
    for found in (dose, freq, duration):
        if found:
            name = name.replace(found.group(0), " ")
    name = _WHEN.sub(" ", name)
    name = _FILLER.sub(" ", name)
    name = re.sub(r"[^\w%.' -]", " ", name)
    name = re.sub(r"\s+", " ", name).strip(" .")
    if not name:
        return None
    return {
        "name": _title(name),
        "dose": dose.group(0),
        "frequency": freq.group(0) if freq else "",
        "duration_days": days,
        "source": text,
    }


def _title(name: str) -> str:
    return " ".join(w if any(c.isdigit() for c in w) else w.capitalize() for w in name.split())


def misheard_word(name: str) -> tuple[str, str] | None:
    """(the word as dictated, the known name it is closest to), e.g. ("Timolo's", "Timolol")."""
    for word in re.findall(r"[A-Za-z][A-Za-z']+", name):
        clean = word.lower().rstrip("'s").rstrip("'")
        close = difflib.get_close_matches(clean, known_names(), n=1, cutoff=0.7)
        if close and clean not in known_names():
            return word, close[0].capitalize()
    return None


def check_name(name: str) -> tuple[bool, str | None]:
    """(known, suggestion). Known if any word (or the whole name) is on the list."""
    known = known_names()
    work = _FORMS.sub(" ", normalise(name)).strip()
    words = [w.rstrip("'s").rstrip("'") for w in re.findall(r"[a-z][a-z']+", work)]
    if work in known or any(w in known for w in words):
        return True, None
    if any(" " in k and k in work for k in known):
        return True, None
    for word in words:
        close = difflib.get_close_matches(word, known, n=1, cutoff=0.7)
        if close:
            return False, close[0].capitalize()
    return False, None


# --- Notes to the patient read as "you" -------------------------------------------------

_SUBJECT = r"(?:he|she|they|the patient|patient)"
_SECOND_PERSON = [
    (re.compile(rf"\b{_SUBJECT}\s+(?:is|are)\b", re.I), "you are"),
    (re.compile(rf"\b{_SUBJECT}\s+(?:has|have)\b", re.I), "you have"),
    (re.compile(rf"\b{_SUBJECT}\s+(?:was|were)\b", re.I), "you were"),
    (re.compile(rf"\b{_SUBJECT}\s+(?:does|do)\b", re.I), "you do"),
    (re.compile(rf"\b{_SUBJECT}\s+(should|must|can|will|may|needs to|need to)\b", re.I), r"you \1"),
    (re.compile(r"\b(?:his|her|their|the patient's|patient's)\b", re.I), "your"),
    (re.compile(r"\b(?:him|them)\b", re.I), "you"),
    (re.compile(rf"\b{_SUBJECT}\b", re.I), "you"),
]


def to_second_person(text: str) -> str:
    """'He is diabetic, so check blood sugar every morning' -> 'You are diabetic, ...'."""
    out = text
    for pattern, repl in _SECOND_PERSON:
        out = pattern.sub(repl, out)
    out = re.sub(r"\byou needs to\b", "you need to", out)
    return out[:1].upper() + out[1:] if out and out != text else out
