"""Dictated medicines are parsed, their names checked, notes turned into "you"."""

from app.rules.medicines import check_name, parse, times_for, to_second_person


def test_a_dictated_medicine_becomes_name_dose_frequency_and_days() -> None:
    med = parse("Timolol 1 drop twice daily for 2 weeks")
    assert med is not None
    assert (med["name"], med["dose"], med["frequency"], med["duration_days"]) == (
        "Timolol",
        "1 drop",
        "twice daily",
        14,
    )
    assert times_for(med["frequency"]) == (["08:00", "20:00"], 1)
    assert parse("Diabetic so check sugar daily") is None  # not a medicine


def test_a_misheard_name_is_caught_with_a_suggestion() -> None:
    med = parse("Timolo's eye drops, 1 drop every week")
    assert med is not None and med["frequency"] == "every week"
    assert check_name(med["name"]) == (False, "Timolol")
    assert check_name("Timolol eye drops") == (True, None)
    assert check_name("Folic acid") == (True, None)
    assert check_name("Zorblax") == (False, None)


def test_frequency_codes_and_hours() -> None:
    assert times_for("bd") == (["08:00", "20:00"], 1)
    assert times_for("every 6 hours") == (["08:00", "12:00", "16:00", "20:00"], 1)
    assert times_for("twice daily") == (["08:00", "20:00"], 1)
    assert times_for("daily") == (["08:00"], 1)


def test_notes_about_the_patient_are_rewritten_to_speak_to_them() -> None:
    assert to_second_person("He is diabetic, so check blood sugar every morning") == (
        "You are diabetic, so check blood sugar every morning"
    )
    assert to_second_person("She should keep her wound dry") == "You should keep your wound dry"
    assert to_second_person("The patient has a pacemaker") == "You have a pacemaker"
    assert to_second_person("Diabetic so check sugar daily") == "Diabetic so check sugar daily"
