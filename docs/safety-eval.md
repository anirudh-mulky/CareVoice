# The safety number: red flags caught in real speech

CareVoice's riskiest step is reading a patient's words: a red flag it misses is a patient who
should have come in and did not. This page says how that is measured, and how to get the number
that matters most: phrases said by native speakers, not written by the team.

## Run it

```bash
cd backend
.venv/bin/python -m app.safety_eval                 # rule engine (demo mode, no keys)
PROVIDER_MODE=real LLM_PROVIDER=groq LLM_API_KEY=... \
  .venv/bin/python -m app.safety_eval --out ../docs/safety-eval-result.md
```

`make safety` runs the first one. Each phrase goes through the same steps as a real report:
translation to English, the `analyse_symptom` task (the configured LLM, with the rule engine as
its fallback) and the decision rules. A red flag counts as caught only when it is matched **and**
the report becomes an alert. The run exits with code 1 if any red flag is missed.

The report prints two separate lines, one per phrase set, so a number from team-written
phrases is never shown as a number from native speakers:

| Set | File | Who wrote it |
|---|---|---|
| Native speakers | `backend/tests/fixtures/eval/native_phrases.yaml` | Said by native Kannada, Tamil and Hindi speakers |
| Team-written | `backend/tests/fixtures/eval/symptoms.yaml` | The team; also the CI gate in `tests/test_eval.py` |

Today the team-written set has 111 phrases in 11 languages (English, Hindi, Kannada, Tamil,
Bengali, Telugu, Marathi, Gujarati, Malayalam, Odia and Punjabi) with 99 red flags, and the
rule engine catches all 99. The phrases in the seven languages added last were written by the
team and no native speaker has checked them yet. The native set is empty until the session
below is run.

The other twelve languages (Urdu, Assamese, Maithili, Santali, Kashmiri, Nepali, Sindhi, Dogri,
Konkani, Manipuri, Bodo and Sanskrit) have no word lists of their own. A report in one of them
is checked only after it is translated to English, which needs live provider keys. Demo mode
cannot measure them.

## Collect 30 to 50 native phrases (about one hour)

1. **Speakers.** At least two native speakers each of Kannada, Tamil and Hindi, ideally older
   people or carers who speak like the patients do. Tell them it is synthetic: they describe
   symptoms they do not have. Record nobody's real health information.
2. **Prompts, not sentences.** Read each speaker a situation in English or their language, and
   ask them to say it as they would to a son or daughter on the phone, mixing English the way
   they normally do. Do not show them a sentence to read. Cover, per language:
   - every red flag of both demo templates (cataract: vision loss, eye pain, redness,
     discharge, flashes, vomiting; C-section: bleeding, fever, wound infection, severe pain,
     leg swelling, breathlessness);
   - at least three **negations** ("no pain, just itching"; *novu illa*, *dard nahi*,
     *vali illa*) and two **traps** that sound negative but are not ("the pain is not going
     down": *novu kadime aagilla*, *dard kam nahi ho raha*);
   - two or three minor symptoms and one plain question.
3. **Record.** Use the app's own patient report screen (Chrome, real mode) or a phone voice
   recorder. Save each clip next to `native_phrases.yaml` as `recordings/<id>.webm` (or .wav,
   .mp3, .m4a). With `PROVIDER_MODE=real` and a Sarvam key, the run transcribes each clip
   itself, which tests speech recognition too.
4. **Write the case.** One line per phrase in `native_phrases.yaml`: what they said (`text`,
   as heard), the expected red flags, minors and outcome, `recorded_by` (initials and
   language) and `checked_by` (the doctor or nurse who agreed the expected flags). The file
   explains each field.
5. **Run** both modes and keep the result in `docs/safety-eval-result.md`.

## Reporting it honestly

- Put the native line on the slide: *"Caught N of N red flags in M phrases said by native
  speakers, missed none"*, or say where it slipped and what was changed.
- Say which mode produced it (rule engine, or the LLM) and the date.
- A false alarm (an alert when the phrase was minor) is extra caution, not a miss: the doctor
  is told and the patient is asked to come in. Report the count anyway.
- The set is small; it shows the approach works, not a clinical accuracy figure.
