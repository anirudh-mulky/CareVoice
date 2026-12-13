# CareVoice

**The doctor speaks once. The patient understands. Both have a record.**

Patients leave hospital with care instructions given once, verbally, often in English, and many
cannot read the printed sheet (after eye surgery, nobody can). CareVoice lets the doctor discharge a
patient by speaking one sentence. The patient and their carer hear the instructions in their own
language, prove they understood by answering a spoken question, and report problems by talking.
The doctor reads each report in English, with red flags first.

Built for the Scaler x Wispr hackathon, Round 2, in the Healthcare access theme.

- **Demo video:** _link to add_
- **Live link:** https://carevoice-production-49fcbb4c.up.railway.app (real mode: Sarvam AI voices
  and speech, Groq AI. Use Chrome; allow the microphone.)
- **Pitch deck:** _link to add_

## Quick start

You need only Docker (Docker Desktop, or Docker Engine with Compose v2.24 or newer). You do not need
a `.env` file or any API keys.

```bash
git clone https://github.com/anirudh-mulky/CareVoice.git
cd CareVoice
docker compose up --build
```

Open **http://localhost:3000** in Chrome. The first build takes a few minutes. The app is ready
when the log says `CareVoice ready on :3000 (demo mode)`.

The database is created and filled with three synthetic demo patients on first start. No real patient
data is used anywhere. The other useful addresses are:

- Health check: http://localhost:3000/api/v1/health
- API docs: http://localhost:3000/api/docs
- Provider status: http://localhost:3000/api/v1/system/status

To stop the app, press `Ctrl+C`. To start again from fresh demo data, use **Reset demo** in the
header, or run `docker compose down -v`.

## Try the core flow (about 5 minutes)

Use two browser windows side by side: one for the doctor and one for the patient. Every voice step
also has a **Type instead** box, so the flow works without a microphone.

1. **Doctor dictates a discharge.** Click **I'm a doctor**, then under **Try as someone at the
   hospital** pick **Dr. Priya Raman** (consultant, Ophthalmology, Jayanagar), then **New discharge**. Tap the mic and
   say (or type): _"Ramesh, 68, cataract right eye, standard template, diabetic so check sugar daily,
   add timolol drops, language Kannada."_ The care card fills itself in. The timolol line has no
   dose, so it is highlighted in yellow and **Approve** stays disabled. Doses are never guessed. Add
   the dose (or remove the line), then approve the card.
2. **Patient hears it in Kannada.** Open the patient link shown after approval. You can also go to
   the main screen, click **I'm a patient**, **Continue as demo patient** and pick Ramesh. The card is in Kannada, with warning
   signs first. Tap play to hear it read aloud. The carer's link shows the same card.
3. **Spoken teach-back.** The app asks when to come back to hospital. If the answer names only some
   of the warning signs, the app explains the missed ones again. After two tries the patient is
   marked **Understood** or **Needs follow-up** on the doctor's dashboard.
4. **Next day.** Click **Simulate next day** (on the doctor dashboard or the patient picker). That
   day's reminder arrives in the chat.
5. **Red flag.** On Ramesh's home screen, tap the big mic and say _"Kannu tumba kempagide, novu
   ide."_ ("My eye is very red and it hurts."). The app reads it back in Kannada; answer **yes**. The
   doctor's dashboard shows a red **Alert** with the Kannada transcript beside the English
   translation. The patient is told straight away to visit the hospital today.
6. **Minor symptom in Hindi.** As Sunita, say _"Tanko ke paas bahut khujli ho rahi hai, aur kuch
   nahi."_ ("A lot of itching near the stitches, nothing else."). The doctor sees the remedy from
   Sunita's own template and approves it, and Sunita receives it in Hindi.
7. **When speech fails.** If a recording is too short or silent, the app asks the patient to say it
   again. After two failed tries, large symptom buttons and **Call hospital** appear.
8. **Record.** The doctor's patient page shows a time-stamped timeline of everything that was sent
   and confirmed.

**Case sheet from a phone.** On **New discharge**, pick **Snap with my phone**. The laptop shows
a QR code; open it on a phone signed in as the same doctor and photograph each page. The pages
appear on the laptop within a few seconds; tap **Read the pages** and the full case record opens:
Patient fields first (what goes on the card), Staff fields below, unclear fields in yellow, and a
**page 3** chip beside each field that opens the photo it came from. Fix a field by typing, or tap
**Say a change** (_"add allergy to sulfa"_) and apply the before/after. **Make the care card** then
goes through the usual review, consent and approval. With no key, photos cannot be read (a text
PDF still can), so the demo has one 3-page record already read, for the synthetic patient Savitha
Rao: signed in as Dr. Priya Raman, open
[localhost:3000/doctor/case-records/8e3a43c9-80a1-5e7c-9b07-f112c30c3953](http://localhost:3000/doctor/case-records/8e3a43c9-80a1-5e7c-9b07-f112c30c3953).

How to trigger every error case on purpose is in [docs/error-handling.md](docs/error-handling.md).

## Safety rules built into the app

- **CareVoice never diagnoses or gives medical advice.** Remedies come only from the doctor's own
  template, and the doctor approves them before they are sent.
- **When unsure, it escalates.** Anything that might be a red flag goes to the doctor as an alert.
  Low speech-recognition confidence also counts as an alert. The patient is told to visit the
  hospital that day.
- **Nothing reaches a patient without the doctor's approval.** The one exception is the automatic
  safety message sent with an alert.
- **Every patient screen** shows a **Call hospital** button and the message "This app does not replace
  your doctor. In an emergency, go to the nearest hospital", in the patient's language.

## Demo mode and real mode

**AI provider:** dictation and symptom reports are read by **Groq** (model `openai/gpt-oss-120b`). Claude (`LLM_PROVIDER=anthropic`) also works. With no key set, the built-in rule engine reads them instead and the staff screens show a **Key not set, using demo mode** badge; nothing crashes.

| | Demo mode (default) | Real mode |
|---|---|---|
| Keys needed | None | Your own Sarvam AI and Groq keys (or a Claude key instead of Groq) |
| Speech to text | Browser Web Speech API (Chrome) | Sarvam AI, on the server |
| Spoken voice | Browser speech synthesis | Sarvam AI, stored as audio |
| Translation | Pre-translated templates and demo phrases | Sarvam AI, or the LLM |
| Understanding dictation and reports | Rule engine with word lists for 11 languages | Groq, with the rule engine as fallback |

### Languages

Patients can choose English or any of India's 22 scheduled languages. Support comes in two tiers:

| | Languages | What works |
|---|---|---|
| Spoken | Hindi, Bengali, Telugu, Marathi, Tamil, Gujarati, Kannada, Malayalam, Odia, Punjabi | Screens, phrases, spoken voice (Sarvam) and the rule engine's red-flag word lists |
| Text | Urdu, Assamese, Maithili, Santali, Kashmiri, Nepali, Sindhi, Dogri, Konkani, Manipuri, Bodo, Sanskrit | Screens and phrases in the language; the phone's own voice, where it has one. In real mode, Sarvam speech-to-text and translation. Red flags are found after translation to English, so **real mode is needed** to catch them in these languages |

Kannada, Tamil and Hindi were there first. Every other language was drafted by the team and **no
native speaker has checked it yet**: the screen text, the patient phrases and the red-flag word
lists. A template's medical content (red flags, medicines) reaches a patient only through
translations a person has checked. Until a language has them, the patient sees that content in
English, marked as not yet translated.

Demo mode starts with no setup. To see real mode without any keys, open the live link above. To use
real mode on your own machine:

1. `cp .env.example .env`. Git ignores `.env`; never commit it.
2. Set `PROVIDER_MODE=real`. Set `STT_PROVIDER`, `TTS_PROVIDER` and `TRANSLATE_PROVIDER` to
   `sarvam` and fill in `SARVAM_API_KEY`. Set `LLM_PROVIDER=groq` with a key from
   https://console.groq.com (free tier), or `LLM_PROVIDER=anthropic` with a Claude key, and fill
   in `LLM_API_KEY`. `LLM_MODEL` is optional (Groq default: `openai/gpt-oss-120b`).
3. Run `docker compose up -d --build`. Then check http://localhost:3000/api/v1/system/status: each
   provider should report `"mode": "real"`.

To translate for free, set `TRANSLATE_PROVIDER=bhashini` with `BHASHINI_USER_ID` and
`BHASHINI_API_KEY` (register at https://bhashini.gov.in/ulca/user/register; both are on the My
Profile page). Bhashini, the Government of India's service, covers all 22 scheduled languages.
With `SARVAM_API_KEY` also set, Sarvam translates whenever Bhashini fails.

Any provider whose key is missing falls back to demo mode. The staff screens then show a **Key not
set, using demo mode** badge; nothing crashes. If a real provider fails during use, the app also
falls back: to browser speech, and to the rule engine for understanding. `.env.example` lists every
setting with its default.

## Architecture

One Docker container serves both the React app and the FastAPI backend on port 3000.

```
Doctor screens (React)      Patient and carer screens (React, mobile)
              \                     /
               FastAPI  /api/v1  (one container, port 3000)
               ├── modules/      one folder per feature; modules talk only through events
               ├── core/events   in-process event bus; every event is also saved to the events table
               ├── providers/    speech, voice, translation, LLM: each has a demo and a real version
               ├── channels/     in-app chat now; WhatsApp and SMS later
               ├── ai/tasks/     extract_template, extract_discharge, score_teachback, analyse_symptom
               └── rules/        keyword lexicons per language (data, not code) and the rule engine
              SQLite in demo (Postgres via DATABASE_URL), audio in ./data/media
```

| Module | What it does | Listens to |
|---|---|---|
| templates | Doctor's care templates, versioned | |
| discharges | Dictation to a care card, with an approval gate | |
| delivery | Sends the care card to the patient and carer, and creates their private links | `discharge.approved` |
| teachback | Asks the spoken question, scores the answer, explains missed signs again | `message.sent` |
| reports | Spoken symptom, read-back, yes or no, English report | |
| outcomes | Alert with safety message; template remedy; doctor reply; close episode | `report.confirmed` |
| reminders | Timed reminders from the template, and Simulate next day | `discharge.approved`, `demo.day_advanced`, `episode.closed` |
| timeline | Read-only time-stamped record for each patient | every event |
| voice | Server-side speech in real mode | |
| demo | Seed data, Reset demo, Simulate next day | |

A new feature, such as SMS alerts, is a new module that listens to events; existing modules do not
change. The full design is in [docs/spec.md](docs/spec.md).

**Stack:** FastAPI, Pydantic v2, SQLAlchemy 2 (Python 3.11). React 19, TypeScript, Vite, Tailwind,
shadcn/ui, TanStack Query. Frontend API types are generated from the backend's OpenAPI schema.

## Develop

```bash
make install   # backend venv and frontend packages
make dev       # API on :8000 and Vite on :5173 with hot reload (Vite proxies /api)
make test      # pytest and vitest
make lint      # ruff, mypy, eslint, tsc
make types     # regenerate frontend API types after an API change (CI fails if they drift)
make reset     # restore the demo data in the local database
```

CI runs the lint, type checks, tests, a secret scan (gitleaks) and a Docker build on every push.

Test counts today: **622 backend tests** (pytest) and **197 frontend tests** (Vitest). The backend
count includes a safety eval of **111 spoken symptom phrases** in 11 languages (13 Kannada,
14 Hindi, 13 Tamil, 14 English, 9 Bengali, and 8 each in Telugu, Marathi, Gujarati, Malayalam,
Odia and Punjabi) that must each land on the right red flag, minor symptom or "escalate". The
team wrote all of them; no native speaker has checked the 57 in the newer languages.

## Hospital structure and sign-in

The demo hospital group is **Vriksha Hospitals** (a made-up name) with three branches in
Bengaluru: Jayanagar, Whitefield and Hebbal. Each branch has departments (Ophthalmology,
Obstetrics and Gynaecology, ...) and wards (Ward 3B, Eye and ENT, ...).

People have a **designation**, and it decides what they see and do:

| Designation | Sees | Can |
|---|---|---|
| Group admin (head office) | every branch | invite anyone, check registrations, switch accounts off |
| Medical superintendent | their branch | invite staff to their branch, check registrations |
| Head of department | their department | everything a consultant can |
| Consultant | their own patients (or their department) | approve and send cards, reply with remedies, close care |
| Resident | their own patients (or their department) | the same, once their registration is checked |
| Nurse in-charge, staff nurse | their ward | prepare discharges, run teach-back, mark alerts handled |
| Care coordinator | their branch | follow up patients, resend links |
| Front desk | their branch | look patients up |

Sign-in works the way a hospital does it:

1. **Nobody signs themselves up.** The group admin or a medical superintendent opens **Staff**,
   fills in the person's name, role, branch, ward or department and council registration, and
   gets a one-time **invite link** (valid 72 hours).
2. The new person opens the link, sees who invited them and for which ward, and **sets their own
   password**. The admin never sees it.
3. They sign in with their **work email or employee ID** (`VH-JYN-1042`) and password.
4. A doctor whose **council registration** is not checked yet can read their patients but cannot
   send a discharge until the superintendent marks it checked. Nobody checks their own.
5. When someone leaves, the admin **switches their account off**: their sessions end at once.

Patients get a UHID (`VH00412873`), and each admission an IP number (`IP-JYN-2612-0001`), ward
and bed. Escalations follow the structure: an unopened alert goes to the other doctors in that
department, then to that ward's nurse station phone.

On the demo deploy (`DEMO_ENDPOINTS=true`) the sign-in page lists every seeded person under
**Try as someone at the hospital**. To sign in as them with a password, set
`DEMO_STAFF_PASSWORD` (10+ characters): on the next start every made-up staff member without a
password gets it, also on a database filled earlier, and also with `DEMO_ENDPOINTS` off (real
sign-in, no "Try as"). Anyone who changed their password keeps their own. Their emails and
employee IDs are in `backend/app/seed/users.json`. All names, numbers and registrations in the
seed data are made up, so never set it on a deploy with real patients.

## Deploying

The Dockerfile builds one container that serves the app and the API on port 3000. A deploy
built from it is **closed by default**: no doctor sign-up and no demo endpoints. Run two
services from the same repo, each with its own variables:

| | Demo (the link for judges) | Pilot (real patients) |
|---|---|---|
| `DEMO_ENDPOINTS` | `true` | `false` (default) |
| `ALLOW_STAFF_SIGNUP` | `false` (default) | `false` (default) |
| `SEED_ON_STARTUP` | `true` (default): fake patients | `false`: no seed data |
| `HOSPITAL_PHONE` | a placeholder, shown as "demo number" | the hospital's real number |
| Staff accounts | "Try as" on the sign-in page | `ADMIN_EMAIL` / `ADMIN_PASSWORD`, then invite links |

**Getting in (no terminal needed):** in the host's variables set `ADMIN_EMAIL` and
`ADMIN_PASSWORD` (10+ characters), and optionally `ADMIN_NAME` and `HOSPITAL_NAME`, then deploy.
On start the app creates that person as the group admin: sign in with them, then invite
everyone else from the **Staff** page. On a deploy with the demo data the admin joins that
hospital; on an empty database (`SEED_ON_STARTUP=false`) it creates the hospital. Changing
the variables later never touches the account; the admin changes their password from
**My profile**. (`python -m app.create_doctor` does the same from a shell.)

SQLite lives in `/app/data`: mount a volume there so
data survives a redeploy.

Every variable has a safe default, so the app starts with none set. Provider keys go only
in the host's variables (Railway), never in the repo.

| Variable | Default | What it does |
|---|---|---|
| `PROVIDER_MODE` | `demo` | `real` uses the keys below; any missing key falls back to demo and shows "Key not set" |
| `SARVAM_API_KEY` | empty | Sarvam speech-to-text, voices and translation |
| `GEMINI_API_KEY`, `GEMINI_VISION_MODEL` | empty, `gemini-3.8-flash` | reads photos and scanned PDFs of discharge summaries first, and turns a multi-page case sheet into the case record (too big for Groq's free tier), with the LLM and then the rule reader as backups. Free tier: Google may use what is sent, so demo summaries only; real patients need a paid key |
| `BHASHINI_USER_ID`, `BHASHINI_API_KEY` | empty | free translation with `TRANSLATE_PROVIDER=bhashini`; Sarvam is the backup |
| `LLM_PROVIDER`, `LLM_MODEL`, `LLM_API_KEY` | empty | the AI that reads dictation and reports: `groq` (or `anthropic`); empty = the rule engine |
| `FRONTEND_ORIGIN` | `http://localhost:5173` | allowed browser origin (CORS): set to the deploy's own URL |
| `DEMO_ENDPOINTS` | `false` | demo doctor sign-in, Reset demo, Simulate next day, demo patient links |
| `ALLOW_STAFF_SIGNUP` | `false` | doctors can create their own account (local dev only; hospitals use invite links) |
| `DEMO_STAFF_PASSWORD` | empty | the password the 18 made-up staff sign in with (10+ characters), given on start to any of them without one; never on a deploy with real patients |
| `SEED_ON_STARTUP` | `true` | add the fake demo patients to an empty database |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | empty | the first group admin, created on start if no account has that email; the way into a deploy |
| `ADMIN_NAME`, `HOSPITAL_NAME`, `HOSPITAL_CITY` | `Hospital admin`, `Hospital`, empty | the admin's name, and the hospital's if the database has none |
| `HOSPITAL_PHONE` | empty | number on the "Call hospital" button and in ward escalations; empty hides the button |
| `TRUSTED_PROXY_HOPS` | `1` | proxies in front of the app (Railway: 1); the rate limiter reads the caller's address from them |
| `DATABASE_URL` | SQLite in `data/` | the database |
| `ENABLED_CHANNELS` | `in_app` | delivery channels; `in_app,webpush` adds reminders on the patient's phone |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | empty | web push keys, from `python -m app.gen_vapid`; empty turns web push off |
| `VAPID_SUBJECT` | `mailto:admin@example.org` | contact the push services see; set the hospital's address |
| `SMS_PROVIDER` | empty | `twilio` sends the ward SMS for alerts nobody opened; empty only logs it |
| `SMS_ACCOUNT_SID`, `SMS_AUTH_TOKEN`, `SMS_FROM` | empty | the SMS provider's account, key and sender number |
| `ALERT_ESCALATE_AFTER_MINUTES`, `ALERT_WARD_AFTER_MINUTES` | `30`, `60` | when an unopened alert goes to the other doctors, then the ward |
| `AUDIO_RETENTION_DAYS` | `90` | voice recordings are deleted this many days after care ends |
| `DOCUMENT_STORE` | `local` | where case sheet photos go: `local` = `MEDIA_DIR/uploads` on the app's volume (mount one at `/app/data` on Railway, or each deploy wipes it); `s3` = an S3-compatible bucket (not built yet) |
| `DOCUMENT_RETENTION_DAYS` | `30` | case sheet photos are deleted this many days after the record's care card is approved; the record stays |
| `UPLOAD_MAX_PAGES`, `UPLOAD_MAX_PAGE_BYTES` | `15`, `10000000` | pages per upload, and bytes per page |
| `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_KEY_ID`, `S3_SECRET` | empty | only for `DOCUMENT_STORE=s3`; keys go in Railway's variables, never in the repo |
| `CONSENT_VERSION` | `2026-12-v1` | saved with each patient's consent; change it when the wording changes |

`.env.example` lists the rest, each with a comment. `docker compose up` turns the demo on for
local runs (demo endpoints, sign-up, a placeholder hospital number).

## Team

Team Sicarios: _names and roles to add_

## Licence

[MIT](LICENSE)

## Credits

- Sign-in photo by [Enio Pereira da Silva](https://unsplash.com/photos/hallway-with-paneled-walls-and-art-mISkLiMzypI)
  on Unsplash, used under the [Unsplash License](https://unsplash.com/license). The other background
  images are painted for CareVoice.
