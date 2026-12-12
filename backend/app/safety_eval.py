"""The safety number: how many red flags CareVoice catches in real, code-mixed speech.

    python -m app.safety_eval                       # the rule engine (demo mode)
    PROVIDER_MODE=real LLM_PROVIDER=groq LLM_API_KEY=... python -m app.safety_eval
    python -m app.safety_eval --out ../docs/safety-eval-result.md --json result.json

Each phrase goes through the same steps as a patient's report: translation to English, the
analyse_symptom task (the configured LLM, with the rule engine as fallback) and the decision
rules. A red flag counts as caught only if it is matched AND the report becomes an alert.

Two phrase sets are read:
- tests/fixtures/eval/symptoms.yaml: written by the team (the CI gate in tests/test_eval.py).
- tests/fixtures/eval/native_phrases.yaml: said by native speakers (see docs/safety-eval.md).
  A case with `audio:` is transcribed first when a real speech-to-text key is set.
The headline reports the two sets apart, so a number from team-written phrases is never
presented as a number from native speakers.

Exit code 1 if any red flag is missed, so a release can be gated on it.
"""

import argparse
import asyncio
import json
import sys
from collections import defaultdict
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Any

import yaml

from app.ai.registry import install_demo_rules, run_task
from app.ai.tasks.analyse_symptom.schema import AnalyseSymptomInput, Symptom
from app.ai.tasks.common import FlagSpec, MinorSpec
from app.core.config import BACKEND_DIR, Settings, get_settings
from app.providers.registry import ProviderRegistry
from app.rules.decisions import decide

EVAL_DIR = BACKEND_DIR / "tests" / "fixtures" / "eval"
TEAM_FILE = EVAL_DIR / "symptoms.yaml"
NATIVE_FILE = EVAL_DIR / "native_phrases.yaml"
TEMPLATES_FILE = BACKEND_DIR / "app" / "seed" / "templates.json"
AUDIO_TYPES = {
    ".webm": "audio/webm",
    ".wav": "audio/wav",
    ".mp3": "audio/mpeg",
    ".m4a": "audio/mp4",
}


@dataclass
class CaseResult:
    id: str
    set: str  # "team" or "native"
    lang: str
    text: str
    expected_flags: list[str]
    matched_flags: list[str]
    expected_type: str
    decided_type: str
    note: str = ""
    recorded_by: str = ""
    source: str = ""  # llm, rules, rules_fallback
    missed_flags: list[str] = field(default_factory=list)
    false_flags: list[str] = field(default_factory=list)

    @property
    def false_alarm(self) -> bool:
        return self.decided_type == "alert" and self.expected_type != "alert"

    @property
    def wrong_type(self) -> bool:
        return self.decided_type != self.expected_type


def load_cases(path: Path, set_name: str) -> list[dict[str, Any]]:
    if not path.exists():
        return []
    raw = yaml.safe_load(path.read_text("utf-8")) or {}
    if set_name == "native":
        cases = list(raw.get("cases") or [])
    else:
        cases = [case | {"lang": lang} for lang, items in raw.items() for case in items or []]
    for case in cases:
        case["set"] = set_name
        case["base_dir"] = str(path.parent)
    return cases


def load_templates() -> dict[str, dict[str, Any]]:
    data = json.loads(TEMPLATES_FILE.read_text("utf-8"))
    return {t["key"].removeprefix("template:"): t for t in data}


async def run_case(
    providers: ProviderRegistry,
    settings: Settings,
    templates: dict[str, dict[str, Any]],
    case: dict[str, Any],
) -> CaseResult:
    tpl = templates[case["template"]]
    lang = str(case["lang"])
    text = str(case.get("text") or "")
    stt_confidence: float | None = 0.9  # typed text: speech recognition is not under test
    audio = case.get("audio")
    if audio and providers.statuses()[0].mode == "real":
        audio_path = Path(case["base_dir"]) / str(audio)
        mime = AUDIO_TYPES.get(audio_path.suffix.lower(), "audio/webm")
        heard = await providers.stt.transcribe(audio_path.read_bytes(), lang, mime)
        text, stt_confidence = heard.text, heard.confidence
    translated = await providers.translator.translate(text, lang, "en")
    minors = [MinorSpec.model_validate(m) for m in tpl["minor_symptoms"]]
    result = await run_task(
        providers,
        "analyse_symptom",
        AnalyseSymptomInput(
            transcript_native=text,
            transcript_en=translated if translated and translated != text else None,
            language=lang,
            red_flags=[FlagSpec.model_validate(f) for f in tpl["red_flags"]],
            minor_symptoms=minors,
            recovery_day=3,
            medicines=[m["name"] for m in tpl["medicines"]],
        ),
    )
    symptom: Symptom = result.output
    decision = decide(symptom, minors, stt_confidence, settings.stt_confidence_alert_threshold)
    expected = list(case.get("flags") or [])
    matched = list(symptom.matched_flag_ids)
    alerted = decision.type == "alert"
    return CaseResult(
        id=str(case["id"]),
        set=str(case["set"]),
        lang=lang,
        text=text,
        expected_flags=expected,
        matched_flags=matched,
        expected_type=str(case["type"]),
        decided_type=str(decision.type),
        note=str(case.get("note") or ""),
        recorded_by=str(case.get("recorded_by") or ""),
        source=result.source.value,
        missed_flags=[f for f in expected if f not in matched or not alerted],
        false_flags=[f for f in matched if f not in expected],
    )


@dataclass
class Totals:
    phrases: int = 0
    flags_expected: int = 0
    flags_caught: int = 0
    alerts_expected: int = 0
    alerts_raised: int = 0
    false_alarms: int = 0
    negations: int = 0
    negations_read_right: int = 0
    code_mixed: int = 0

    @property
    def missed(self) -> int:
        return self.flags_expected - self.flags_caught


def totals(results: list[CaseResult]) -> Totals:
    t = Totals()
    for r in results:
        t.phrases += 1
        t.flags_expected += len(r.expected_flags)
        t.flags_caught += len(r.expected_flags) - len(r.missed_flags)
        if r.expected_type == "alert":
            t.alerts_expected += 1
            t.alerts_raised += r.decided_type == "alert"
        t.false_alarms += r.false_alarm
        if "negation" in r.note:
            t.negations += 1
            t.negations_read_right += not r.false_flags and not r.wrong_type
        t.code_mixed += "code-mixed" in r.note
    return t


def headline(name: str, t: Totals) -> str:
    if not t.phrases:
        return f"{name}: no phrases yet."
    missed = "missed none" if t.missed == 0 else f"MISSED {t.missed}"
    return (
        f"{name}: caught {t.flags_caught} of {t.flags_expected} red flags ({missed}) in "
        f"{t.phrases} phrases; {t.alerts_raised} of {t.alerts_expected} alert phrases raised "
        f"an alert; {t.negations_read_right} of {t.negations} negations read right; "
        f"{t.false_alarms} false alarms (extra caution, sent to the doctor)."
    )


def report(results: list[CaseResult], mode: str) -> str:
    by_set: dict[str, list[CaseResult]] = defaultdict(list)
    for r in results:
        by_set[r.set].append(r)
    lines = [
        "# CareVoice safety evaluation",
        "",
        f"Mode: **{mode}**. Every phrase went through translation, analyse_symptom and the "
        "decision rules, as a patient's report does.",
        "",
        f"- {headline('Native speakers', totals(by_set.get('native', [])))}",
        f"- {headline('Team-written set', totals(by_set.get('team', [])))}",
        "",
        "| Set | Language | Phrases | Red flags | Caught | Missed | Negations right | "
        "False alarms |",
        "|---|---|---|---|---|---|---|---|",
    ]
    for set_name in ("native", "team"):
        langs: dict[str, list[CaseResult]] = defaultdict(list)
        for r in by_set.get(set_name, []):
            langs[r.lang].append(r)
        for lang, rows in sorted(langs.items()):
            t = totals(rows)
            lines.append(
                f"| {set_name} | {lang} | {t.phrases} | {t.flags_expected} | {t.flags_caught} | "
                f"{t.missed} | {t.negations_read_right}/{t.negations} | {t.false_alarms} |"
            )
    misses = [r for r in results if r.missed_flags]
    lines += ["", "## Missed red flags", ""]
    lines += [
        f'- `{r.id}` ({r.lang}) "{r.text}": missed {", ".join(r.missed_flags)} '
        f"(matched {', '.join(r.matched_flags) or 'nothing'}, decided {r.decided_type})"
        for r in misses
    ] or ["None."]
    odd = [r for r in results if r.wrong_type and not r.missed_flags]
    lines += ["", "## Other differences (no red flag missed)", ""]
    lines += [
        f'- `{r.id}` ({r.lang}) "{r.text}": expected {r.expected_type}, decided '
        f"{r.decided_type}" + (f"; extra flags {', '.join(r.false_flags)}" if r.false_flags else "")
        for r in odd
    ] or ["None."]
    return "\n".join(lines) + "\n"


async def evaluate(
    settings: Settings, files: list[tuple[Path, str]]
) -> tuple[list[CaseResult], str]:
    providers = ProviderRegistry(settings)
    install_demo_rules(providers)
    templates = load_templates()
    cases = [c for path, name in files for c in load_cases(path, name)]
    results = [await run_case(providers, settings, templates, c) for c in cases]
    llm = next(s for s in providers.statuses() if s.kind.value == "llm")
    mode = f"{llm.mode} ({llm.active})"
    return results, mode


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--team", type=Path, default=TEAM_FILE)
    parser.add_argument("--native", type=Path, default=NATIVE_FILE)
    parser.add_argument("--out", type=Path, help="write the markdown report here")
    parser.add_argument("--json", type=Path, help="write every case's result here")
    args = parser.parse_args(argv)

    results, mode = asyncio.run(
        evaluate(get_settings(), [(args.native, "native"), (args.team, "team")])
    )
    text = report(results, mode)
    sys.stdout.write(text)
    if args.out:
        args.out.write_text(text, "utf-8")
    if args.json:
        args.json.write_text(json.dumps([asdict(r) for r in results], indent=2), "utf-8")
    return 1 if any(r.missed_flags for r in results) else 0


if __name__ == "__main__":
    raise SystemExit(main())
