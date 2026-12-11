"""The safety-number report: native-speaker phrases are counted apart, and a miss fails."""

from pathlib import Path

from app.safety_eval import NATIVE_FILE, TEAM_FILE, main


def test_the_team_set_misses_no_red_flag(tmp_path: Path) -> None:
    out = tmp_path / "result.md"
    assert main(["--out", str(out), "--json", str(tmp_path / "r.json")]) == 0
    text = out.read_text("utf-8")
    assert "Team-written set: caught 99 of 99 red flags (missed none)" in text
    assert "Native speakers:" in text


def test_native_phrases_are_reported_on_their_own_line(tmp_path: Path) -> None:
    native = tmp_path / "native.yaml"
    native.write_text(
        "cases:\n"
        '  - {id: kn-n01, lang: kn, template: cataract, text: "kannu kempagide, novu ide",\n'
        '     flags: [rf_redness, rf_eye_pain], type: alert, recorded_by: "T, Kannada"}\n',
        "utf-8",
    )
    out = tmp_path / "result.md"
    assert (
        main(["--native", str(native), "--team", str(tmp_path / "none.yaml"), "--out", str(out)])
        == 0
    )
    text = out.read_text("utf-8")
    assert "Native speakers: caught 2 of 2 red flags (missed none) in 1 phrases" in text
    assert "Team-written set: no phrases yet." in text


def test_a_missed_red_flag_fails_the_run(tmp_path: Path) -> None:
    native = tmp_path / "native.yaml"
    # A red flag the template has but these words do not say: counted as missed.
    native.write_text(
        "cases:\n"
        '  - {id: x-01, lang: en, template: cataract, text: "my eye is fine",\n'
        "     flags: [rf_vision_loss], type: alert}\n",
        "utf-8",
    )
    out = tmp_path / "result.md"
    assert (
        main(["--native", str(native), "--team", str(tmp_path / "none.yaml"), "--out", str(out)])
        == 1
    )
    assert "MISSED 1" in out.read_text("utf-8")


def test_the_phrase_files_exist() -> None:
    assert TEAM_FILE.exists() and NATIVE_FILE.exists()
