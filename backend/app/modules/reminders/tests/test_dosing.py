"""Dose schedules come from each medicine's frequency and duration."""

from app.modules.reminders.dosing import plan, reminder_text
from app.rules.medicines import times_for


def test_frequencies_become_clock_times() -> None:
    assert times_for("4 times a day") == (["08:00", "12:00", "16:00", "20:00"], 1)
    assert times_for("4 times a day, then as the doctor reduces it") == (
        ["08:00", "12:00", "16:00", "20:00"],
        1,
    )
    assert times_for("2 times a day") == (["08:00", "20:00"], 1)
    assert times_for("twice a day") == (["08:00", "20:00"], 1)
    assert times_for("once a day") == (["08:00"], 1)
    assert times_for("at night") == (["21:00"], 1)
    assert times_for("1 drop every week") == (["08:00"], 7)


def test_when_needed_medicines_are_not_scheduled() -> None:
    assert times_for("when needed") is None
    assert times_for("up to 3 times a day when in pain") is None
    assert times_for("at night when needed") is None


def test_the_cataract_plan_reminds_four_times_a_day_not_three_times_a_week() -> None:
    meds = [
        {
            "name": "Moxifloxacin",
            "dose": "1 drop",
            "frequency": "4 times a day",
            "duration_days": 7,
        },
        {"name": "Pred", "dose": "1 drop", "frequency": "4 times a day", "duration_days": 28},
        {"name": "Lubricant", "dose": "1 drop", "frequency": "when needed", "duration_days": 30},
        {"name": "Mystery", "dose": "1", "frequency": "as you like", "duration_days": 3},
    ]
    slots, unread = plan(meds)
    day1 = [at for (day, at) in slots if day == 1]
    assert day1 == ["08:00", "12:00", "16:00", "20:00"]
    assert [m["name"] for m in slots[(1, "08:00")]] == ["Moxifloxacin", "Pred"]  # one reminder
    assert [m["name"] for m in slots[(8, "08:00")]] == ["Pred"]  # moxifloxacin (7 days) stopped
    assert (29, "08:00") not in slots
    assert unread == ["Mystery"]  # shown to the doctor, never guessed


def test_reminder_text_is_in_the_patients_language() -> None:
    meds = [{"name": "Moxifloxacin 0.5% eye drops", "dose": "1 drop"}]
    assert (
        reminder_text("en", meds) == "Time for your medicine: Moxifloxacin 0.5% eye drops (1 drop)."
    )
    assert reminder_text("kn", meds) == "ಔಷಧಿ ತೆಗೆದುಕೊಳ್ಳುವ ಸಮಯ: Moxifloxacin 0.5% eye drops (1 ಹನಿ)."
    assert "1 गोली" in reminder_text("hi", [{"name": "Iron", "dose": "1 tablet"}])
