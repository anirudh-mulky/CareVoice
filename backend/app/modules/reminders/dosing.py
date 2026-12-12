"""Dose reminders from each medicine's frequency and duration.

"4 times a day" for 7 days becomes 08:00, 12:00, 16:00 and 20:00 on days 1-7. Medicines due at
the same time share one reminder. "When needed" medicines get no schedule: the patient takes
them only if they need them. A frequency the rules cannot read gets no schedule either, and is
listed so the doctor sees it (the card still shows the medicine).
"""

import re
from collections import defaultdict
from functools import lru_cache
from pathlib import Path
from typing import Any

import yaml

from app.rules.medicines import AS_NEEDED, times_for


@lru_cache
def _phrases() -> dict[str, Any]:
    data: dict[str, Any] = yaml.safe_load(
        (Path(__file__).with_name("data") / "dose_phrases.yaml").read_text(encoding="utf-8")
    )
    return data


def dose_in(language: str, dose: str) -> str:
    units: dict[str, dict[str, str]] = _phrases()["units"]

    def swap(match: re.Match[str]) -> str:
        word = match.group(0)
        return units.get(word.lower(), {}).get(language, word)

    return re.sub(r"[A-Za-z]+", swap, dose) if language != "en" else dose


def reminder_text(language: str, medicines: list[dict[str, str]]) -> str:
    items = ", ".join(
        f"{m['name']} ({dose_in(language, m['dose'])})" if m.get("dose") else m["name"]
        for m in medicines
    )
    phrases: dict[str, str] = _phrases()["phrases"]
    return phrases.get(language, phrases["en"]).format(items=items)


Slots = dict[tuple[int, str], list[dict[str, str]]]


def plan(medicines: list[dict[str, Any]]) -> tuple[Slots, list[str]]:
    """{(day, "HH:MM"): [medicine, ...]} and the names of medicines the rules could not read."""
    slots: Slots = defaultdict(list)
    unread: list[str] = []
    for med in medicines:
        name = str(med.get("name", "")).strip()
        frequency = str(med.get("frequency", ""))
        if not name:
            continue
        when = times_for(frequency)
        if when is None:
            if not AS_NEEDED.search(frequency.lower()):
                unread.append(name)
            continue
        times, every = when
        days = int(med.get("duration_days") or 1)
        for day in range(1, days + 1, every):
            for at in times:
                slots[(day, at)].append({"name": name, "dose": str(med.get("dose", ""))})
    return dict(sorted(slots.items())), unread
