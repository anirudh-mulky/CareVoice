"""Every medicine read from a summary must be found in the summary's own text.

Whatever model pulled the fields out (an LLM or the rule engine), a medicine whose name, dose
or frequency does not appear in the text it was read from is marked unclear, so the doctor
must check it before approving. This catches the worst error: a model inventing a dose.
"""

import re

from app.ai.tasks.extract_summary.schema import DischargeSummary

NUMBER = re.compile(r"\d+(?:\.\d+)?")
# How summaries write "N times a day": the number in the reading may come from these.
TIMES_A_DAY = {
    "1": ("od", "once"),
    "2": ("bd", "bid", "twice"),
    "3": ("tds", "tid", "thrice"),
    "4": ("qid", "qds"),
}


def _numbers(text: str) -> set[str]:
    return {n.lstrip("0") or "0" for n in NUMBER.findall(text)}


def _words(text: str) -> set[str]:
    return set(re.findall(r"[a-z]+", text.lower()))


def unfound(summary: DischargeSummary, text: str) -> list[tuple[int, str]]:
    """(medicine index, what was not found) for each medicine the text does not back up."""
    words, numbers = _words(text), _numbers(text)
    out: list[tuple[int, str]] = []
    for i, med in enumerate(summary.medicines):
        missing: list[str] = []
        name_words = sorted(re.findall(r"[a-z]{4,}", med.name.lower()), key=len, reverse=True)
        if name_words and name_words[0] not in words:
            missing.append("name")
        if med.dose and not _numbers(med.dose) <= numbers:
            missing.append("dose")
        if med.frequency:
            for n in _numbers(med.frequency) - numbers:
                if not words & set(TIMES_A_DAY.get(n, ())):
                    missing.append("frequency")
                    break
        if missing:
            out.append((i, " and ".join(missing)))
    return out
