"""Allergy check: does a card line name something the patient is allergic to?

The template's medicines and minor-symptom remedies were written for every patient; the
discharge summary says what this patient reacts to. A match blocks approval until staff
check it with the doctor. Matching is deliberately broad (whole words and drug classes);
a false alarm costs one tick, a miss could cost far more.
"""

import re
from functools import lru_cache
from pathlib import Path
from typing import Any

import yaml

from app.rules.text import normalise

_WORD = re.compile(r"[a-z][a-z-]{2,}")


@lru_cache
def _data() -> dict[str, Any]:
    data: dict[str, Any] = yaml.safe_load(
        (Path(__file__).with_name("data") / "allergy_classes.yaml").read_text("utf-8")
    )
    return data


def allergen_terms(allergy: str) -> set[str]:
    """The words to look for in a card line for one allergy ("Sulfa drugs (rash)" -> sulfa...)."""
    work = normalise(re.sub(r"\([^)]*\)", " ", allergy))
    ignore = set(_data()["ignore"])
    words = [w for w in _WORD.findall(work) if w not in ignore]
    terms = set(words)
    classes: dict[str, list[str]] = _data()["classes"]
    for cls, members in classes.items():
        if cls in work or any(w.startswith(cls) for w in words):
            terms |= {normalise(m) for m in members}
    return {t for t in terms if len(t) >= 4}


def conflicts(allergies: list[str], lines: list[str]) -> list[tuple[str, str]]:
    """(allergy, line) for every line that names something from an allergy."""
    out: list[tuple[str, str]] = []
    for allergy in allergies:
        terms = allergen_terms(allergy)
        for line in lines:
            text = f" {normalise(line)} "
            if any(re.search(rf"(?<![a-z]){re.escape(t)}", text) for t in terms):
                out.append((allergy, line))
    return out
