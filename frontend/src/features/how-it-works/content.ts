/**
 * Everything the walkthrough says, per language: the step captions, and the patient each
 * language follows. The patients and their care-card wording come from the demo seed data
 * (backend/app/seed), so the pictures match what the app really shows.
 * The Kannada, Hindi and Tamil captions need a native speaker's check, like the rest of the app.
 */
import type { SceneId } from "./Scenes";

export type WalkLang = "en" | "kn" | "hi" | "ta";
export const WALK_LANGS: { code: WalkLang; label: string }[] = [
  { code: "en", label: "English" },
  { code: "kn", label: "ಕನ್ನಡ" },
  { code: "hi", label: "हिंदी" },
  { code: "ta", label: "தமிழ்" },
];

export type Actor = "doctor" | "patient" | "carevoice";

/** The patient each language follows, with what their phone shows (their own language). */
export type Story = {
  patientLang: "kn" | "hi" | "ta";
  name: string;
  carer: string;
  dictation: string;
  card: { template: string; side: string; language: string; extra: string; unclear: string };
  redFlagsTitle: string;
  redFlags: string[];
  listen: string;
  teachTitle: string;
  teachQuestion: string;
  teachAnswer: string;
  teachMissedLabel: string;
  teachMissed: string;
  reminder: string;
  reminderLabel: string;
  dayLabel: string;
  micLabel: string;
  saidRomanised: string;
  saidNative: string;
  saidEnglish: string;
  readBack: string;
  yes: string;
  no: string;
  matchedFlags: string[];
  medicine: string;
  safety: string;
  remedy: string;
};

const RAMESH: Story = {
  patientLang: "kn",
  name: "Ramesh",
  carer: "Kiran",
  dictation:
    "Ramesh, 68, cataract right eye, standard template, diabetic so check sugar daily, add timolol drops, language Kannada.",
  card: { template: "Cataract surgery", side: "Right eye", language: "ಕನ್ನಡ", extra: "Check sugar daily", unclear: "Timolol drops" },
  redFlagsTitle: "ಇವುಗಳಲ್ಲಿ ಯಾವುದಾದರೂ ಆದರೆ ಇಂದೇ ಆಸ್ಪತ್ರೆಗೆ ಬನ್ನಿ",
  redFlags: ["ದೃಷ್ಟಿ ಇದ್ದಕ್ಕಿದ್ದಂತೆ ಕಡಿಮೆಯಾದರೆ ಅಥವಾ ಕಾಣಿಸದಿದ್ದರೆ", "ಕಣ್ಣಿನ ನೋವು ಹೆಚ್ಚಾಗುತ್ತಿದ್ದರೆ", "ಕಣ್ಣು ಹೆಚ್ಚು ಕೆಂಪಾಗುತ್ತಿದ್ದರೆ"],
  listen: "ಕೇಳಿ",
  teachTitle: "ಎಚ್ಚರಿಕೆಯ ಲಕ್ಷಣಗಳು ನಿಮಗೆ ಗೊತ್ತೇ?",
  teachQuestion: "ಯಾವಾಗ ಆಸ್ಪತ್ರೆಗೆ ಮತ್ತೆ ಬರಬೇಕು ಎಂದು ಹೇಳಿ.",
  teachAnswer: "ಕಣ್ಣು ಕೆಂಪಾದರೆ, ನೋವು ಹೆಚ್ಚಾದರೆ…",
  teachMissedLabel: "ಇನ್ನೂ ಒಂದು ಲಕ್ಷಣ:",
  teachMissed: "ದೃಷ್ಟಿ ಇದ್ದಕ್ಕಿದ್ದಂತೆ ಕಡಿಮೆಯಾದರೆ",
  reminder: "ಕಣ್ಣಿನ ಹನಿ ಹಾಕುವ ಸಮಯ. ನಿಮ್ಮ ಕಣ್ಣು ಕೆಂಪಾಗಿದೆಯೇ ಅಥವಾ ನೋವಿದೆಯೇ? ಮೈಕ್ ಒತ್ತಿ ಹೇಳಿ.",
  reminderLabel: "ನೆನಪಿನ ಸಂದೇಶ",
  dayLabel: "ದಿನ 3",
  micLabel: "ಒತ್ತಿ ಮಾತನಾಡಿ",
  saidRomanised: "Kannu tumba kempagide, novu ide.",
  saidNative: "ಕಣ್ಣು ತುಂಬಾ ಕೆಂಪಾಗಿದೆ, ನೋವು ಇದೆ.",
  saidEnglish: "My eye is very red, and there is pain.",
  readBack: "ನೀವು ಹೇಳಿದ್ದು: ತುಂಬಾ ಕೆಂಪು ಮತ್ತು ನೋವು. ಇದು ಸರಿಯೇ?",
  yes: "ಹೌದು, ಕಳುಹಿಸಿ",
  no: "ಇಲ್ಲ",
  matchedFlags: ["Increasing redness of the eye", "Increasing eye pain that painkillers do not relieve"],
  medicine: "Moxifloxacin eye drops",
  safety: "ದಯವಿಟ್ಟು ಇಂದೇ ಆಸ್ಪತ್ರೆಗೆ ಬನ್ನಿ.",
  remedy: "ಕಣ್ಣು ಗುಣವಾಗುವಾಗ ಸ್ವಲ್ಪ ತುರಿಕೆ ಸಾಮಾನ್ಯ. ಹೇಳಿದಂತೆ ತೇವದ ಹನಿ ಹಾಕಿ. ಕಣ್ಣು ಉಜ್ಜಬೇಡಿ.",
};

const SUNITA: Story = {
  patientLang: "hi",
  name: "Sunita",
  carer: "Arjun",
  dictation: "Sunita, 29, C-section, standard template, add iron tablets, language Hindi.",
  card: { template: "C-section", side: "Not applicable", language: "हिंदी", extra: "—", unclear: "Iron tablets" },
  redFlagsTitle: "इनमें से कुछ भी हो तो आज ही अस्पताल आएँ",
  redFlags: ["बहुत ज़्यादा खून आना या बड़े थक्के", "बुखार (38°C या ज़्यादा) या कंपकंपी", "टांके लाल, सूजे हुए, मवाद निकलना या खुल जाना"],
  listen: "सुनें",
  teachTitle: "क्या आपको ख़तरे के लक्षण पता हैं?",
  teachQuestion: "बताइए कि आपको अस्पताल कब वापस आना चाहिए।",
  teachAnswer: "बहुत खून आए या बुखार हो तो…",
  teachMissedLabel: "एक और लक्षण:",
  teachMissed: "टांके लाल, सूजे हुए, मवाद निकलना या खुल जाना",
  reminder: "आपके टांके कैसे हैं? अगर लाल हैं, रिस रहे हैं या बहुत दर्द है, तो माइक दबाकर बताएँ।",
  reminderLabel: "याद दिलाना",
  dayLabel: "दिन 3",
  micLabel: "दबाएँ और बोलें",
  saidRomanised: "Tanko se mawad nikal raha hai aur bukhar hai.",
  saidNative: "टांकों से मवाद निकल रहा है और बुखार है।",
  saidEnglish: "Pus is coming from the stitches, and I have a fever.",
  readBack: "आपने बताया: मवाद और बुखार। क्या यह सही है?",
  yes: "हाँ, भेज दीजिए",
  no: "नहीं",
  matchedFlags: ["Wound red, swollen, leaking pus or opening", "Fever of 38°C (100.4°F) or more, or chills"],
  medicine: "Cefuroxime 500 mg",
  safety: "कृपया आज ही अस्पताल आएँ।",
  remedy: "टांके भरते समय खुजली आम है। जगह को साफ़ और सूखा रखें, खुजाएँ नहीं।",
};

const MURUGAN: Story = {
  patientLang: "ta",
  name: "Murugan",
  carer: "Lakshmi",
  dictation: "Murugan, 55, cataract left eye, standard template, add timolol drops, language Tamil.",
  card: { template: "Cataract surgery", side: "Left eye", language: "தமிழ்", extra: "—", unclear: "Timolol drops" },
  redFlagsTitle: "இவற்றில் ஏதாவது இருந்தால் இன்றே மருத்துவமனைக்கு வாருங்கள்",
  redFlags: ["பார்வை திடீரென குறைந்தால் அல்லது தெரியாமல் போனால்", "கண் வலி அதிகரித்தால்", "கண் சிவப்பு அதிகரித்தால்"],
  listen: "கேளுங்கள்",
  teachTitle: "எச்சரிக்கை அறிகுறிகள் உங்களுக்குத் தெரியுமா?",
  teachQuestion: "எப்போது மருத்துவமனைக்கு மீண்டும் வர வேண்டும் என்று சொல்லுங்கள்.",
  teachAnswer: "கண் சிவந்தால், வலி அதிகமானால்…",
  teachMissedLabel: "இன்னும் ஒரு அறிகுறி:",
  teachMissed: "பார்வை திடீரென குறைந்தால்",
  reminder: "கண் சொட்டு மருந்து நேரம். உங்கள் கண் சிவப்பாக அல்லது வலியாக உள்ளதா? மைக்கைத் தட்டிச் சொல்லுங்கள்.",
  reminderLabel: "நினைவூட்டல்",
  dayLabel: "நாள் 3",
  micLabel: "தட்டிப் பேசுங்கள்",
  saidRomanised: "Kann romba sivappa irukku, valikkudhu.",
  saidNative: "கண் ரொம்ப சிவப்பா இருக்கு, வலிக்குது.",
  saidEnglish: "My eye is very red and it hurts.",
  readBack: "நீங்கள் சொன்னது: ரொம்ப சிவப்பு மற்றும் வலி. இது சரியா?",
  yes: "ஆம், அனுப்புங்கள்",
  no: "இல்லை",
  matchedFlags: ["Increasing redness of the eye", "Increasing eye pain that painkillers do not relieve"],
  medicine: "Moxifloxacin eye drops",
  safety: "தயவுசெய்து இன்றே மருத்துவமனைக்கு வாருங்கள்.",
  remedy: "கண் குணமாகும்போது லேசான அரிப்பு சாதாரணம். சொன்னபடி ஈரப்பத சொட்டு மருந்து போடுங்கள்.",
};

export type StepText = { scene: SceneId; actor: Actor; title: string; body: string };

export type Copy = {
  story: Story;
  eyebrow: string;
  title: string;
  intro: string;
  scroll: string;
  stepOf: (n: number, total: number) => string;
  actors: Record<Actor, string>;
  notes: { oneSentence: string; carer: string; understood: string; heardAtOnce: string };
  steps: StepText[];
  endTitle: string;
  endBody: string;
  tryDoctor: string;
  tryPatient: string;
  languageLabel: string;
};

const SCENES: { scene: SceneId; actor: Actor }[] = [
  { scene: "dictate", actor: "doctor" },
  { scene: "check", actor: "carevoice" },
  { scene: "deliver", actor: "patient" },
  { scene: "teachback", actor: "patient" },
  { scene: "reminder", actor: "carevoice" },
  { scene: "speak", actor: "patient" },
  { scene: "alert", actor: "doctor" },
  { scene: "outcomes", actor: "doctor" },
  { scene: "record", actor: "carevoice" },
];

const withScenes = (texts: [string, string][]): StepText[] =>
  SCENES.map((s, i) => ({ ...s, title: texts[i]![0], body: texts[i]![1] }));

export const COPY: Record<WalkLang, Copy> = {
  en: {
    story: RAMESH,
    eyebrow: "How it works",
    title: "From one spoken sentence to a safe recovery at home",
    intro: "Follow Ramesh, 68, home after cataract surgery. His care team speaks English; he speaks Kannada.",
    scroll: "Scroll to begin",
    stepOf: (n, total) => `Step ${n} of ${total}`,
    actors: { doctor: "Doctor", patient: "Patient and carer", carevoice: "CareVoice" },
    notes: {
      oneSentence: "One sentence. About ten seconds.",
      carer: "The same card reaches the carer's phone",
      understood: "Understood, on the doctor's list",
      heardAtOnce: "The patient hears at once:",
    },
    steps: withScenes([
      ["The doctor speaks once", "No more repeating the same discharge talk. The doctor says one sentence: who the patient is, the surgery, anything extra, and the patient's language."],
      ["A care card, checked before it goes", "CareVoice fills in the doctor's own template. Anything unclear, like a medicine without a dose, turns yellow and stops it being sent. Doses are never guessed."],
      ["The patient hears it in their own language", "The card reaches the patient's and the carer's phones, warning signs first. They can play it as often as they like, even after eye surgery when reading is hard."],
      ["Proof that they understood", "CareVoice asks when they should come back to hospital, and the patient answers by talking. Missed warning signs are explained again."],
      ["Reminders on the right day", "On the days the doctor's template sets, the patient hears a reminder and is asked how they feel."],
      ["Telling how they feel, by talking", "The patient taps the big mic and speaks naturally, even mixing languages. CareVoice reads back what it understood, and they say yes or no. Nothing is sent on a guess."],
      ["An English report, warning signs first", "The doctor reads the patient's own words beside an English translation, with the recording, the day of recovery and the medicines. A warning sign raises an alert, and the patient is told at once to come today."],
      ["Every answer comes from the doctor", "A minor symptom gets the remedy from the doctor's own template, sent only after approval. Anything else gets the doctor's reply, translated. CareVoice never diagnoses."],
      ["And everyone has a record", "Every message, answer and alert is time-stamped. No more “we were never told”."],
    ]),
    endTitle: "See it for yourself",
    endBody: "Everything here works in this demo, with synthetic patients. Open both sides in two windows and try it.",
    tryDoctor: "Try the doctor's side",
    tryPatient: "Try the patient's side",
    languageLabel: "Walkthrough language",
  },
  kn: {
    story: RAMESH,
    eyebrow: "ಇದು ಹೇಗೆ ಕೆಲಸ ಮಾಡುತ್ತದೆ",
    title: "ಒಂದು ಮಾತಿನಿಂದ ಮನೆಯಲ್ಲಿ ಸುರಕ್ಷಿತ ಚೇತರಿಕೆಯವರೆಗೆ",
    intro: "ಕಣ್ಣಿನ ಪೊರೆ ಶಸ್ತ್ರಚಿಕಿತ್ಸೆಯ ನಂತರ ಮನೆಗೆ ಹೋಗುವ 68 ವರ್ಷದ ರಮೇಶ್ ಅವರ ಜೊತೆ ಬನ್ನಿ.",
    scroll: "ಶುರು ಮಾಡಲು ಕೆಳಗೆ ಸರಿಸಿ",
    stepOf: (n, total) => `${total} ರಲ್ಲಿ ${n}ನೇ ಹಂತ`,
    actors: { doctor: "ವೈದ್ಯರು", patient: "ರೋಗಿ ಮತ್ತು ಆರೈಕೆದಾರರು", carevoice: "CareVoice" },
    notes: {
      oneSentence: "ಒಂದೇ ವಾಕ್ಯ. ಸುಮಾರು ಹತ್ತು ಸೆಕೆಂಡು.",
      carer: "ಅದೇ ಕಾರ್ಡ್ ಆರೈಕೆದಾರರ ಫೋನಿಗೂ ಬರುತ್ತದೆ",
      understood: "ಅರ್ಥವಾಗಿದೆ, ವೈದ್ಯರ ಪಟ್ಟಿಯಲ್ಲಿ",
      heardAtOnce: "ರೋಗಿಗೆ ತಕ್ಷಣ ಕೇಳಿಸುತ್ತದೆ:",
    },
    steps: withScenes([
      ["ವೈದ್ಯರು ಒಮ್ಮೆ ಮಾತನಾಡುತ್ತಾರೆ", "ಅದೇ ಮಾತನ್ನು ಮತ್ತೆ ಮತ್ತೆ ಹೇಳಬೇಕಿಲ್ಲ. ವೈದ್ಯರು ಒಂದೇ ವಾಕ್ಯ ಹೇಳುತ್ತಾರೆ: ರೋಗಿ ಯಾರು, ಯಾವ ಶಸ್ತ್ರಚಿಕಿತ್ಸೆ, ಹೆಚ್ಚಿನ ಸೂಚನೆ, ಮತ್ತು ರೋಗಿಯ ಭಾಷೆ."],
      ["ಕಳುಹಿಸುವ ಮೊದಲು ಪರಿಶೀಲನೆ", "CareVoice ವೈದ್ಯರ ಸ್ವಂತ ಮಾದರಿಯನ್ನು ತುಂಬುತ್ತದೆ. ಡೋಸ್ ಇಲ್ಲದ ಔಷಧಿಯಂತಹ ಅಸ್ಪಷ್ಟ ವಿಷಯ ಹಳದಿಯಾಗುತ್ತದೆ, ಕಳುಹಿಸಲು ಆಗುವುದಿಲ್ಲ. ಡೋಸ್ ಅನ್ನು ಎಂದಿಗೂ ಊಹಿಸುವುದಿಲ್ಲ."],
      ["ರೋಗಿಗೆ ಅವರ ಭಾಷೆಯಲ್ಲೇ ಕೇಳಿಸುತ್ತದೆ", "ಕಾರ್ಡ್ ರೋಗಿ ಮತ್ತು ಆರೈಕೆದಾರರ ಫೋನಿಗೆ ಬರುತ್ತದೆ, ಎಚ್ಚರಿಕೆಯ ಲಕ್ಷಣಗಳು ಮೊದಲು. ಎಷ್ಟು ಬಾರಿ ಬೇಕಾದರೂ ಕೇಳಬಹುದು."],
      ["ಅರ್ಥವಾಗಿದೆ ಎಂಬುದಕ್ಕೆ ಪುರಾವೆ", "ಯಾವಾಗ ಆಸ್ಪತ್ರೆಗೆ ಬರಬೇಕು ಎಂದು CareVoice ಕೇಳುತ್ತದೆ, ರೋಗಿ ಮಾತಿನಲ್ಲೇ ಉತ್ತರಿಸುತ್ತಾರೆ. ಬಿಟ್ಟುಹೋದ ಲಕ್ಷಣಗಳನ್ನು ಮತ್ತೆ ವಿವರಿಸುತ್ತದೆ."],
      ["ಸರಿಯಾದ ದಿನ ನೆನಪಿನ ಸಂದೇಶ", "ವೈದ್ಯರ ಮಾದರಿಯಲ್ಲಿ ಇರುವ ದಿನಗಳಲ್ಲಿ ರೋಗಿಗೆ ನೆನಪಿನ ಸಂದೇಶ ಕೇಳಿಸುತ್ತದೆ, ಮತ್ತು ಹೇಗಿದ್ದೀರಿ ಎಂದು ಕೇಳುತ್ತದೆ."],
      ["ಮಾತಿನಲ್ಲೇ ತೊಂದರೆ ಹೇಳುವುದು", "ರೋಗಿ ದೊಡ್ಡ ಮೈಕ್ ಒತ್ತಿ ಸಹಜವಾಗಿ ಮಾತನಾಡುತ್ತಾರೆ. CareVoice ತಾನು ಅರ್ಥಮಾಡಿಕೊಂಡದ್ದನ್ನು ಓದಿ ಹೇಳುತ್ತದೆ, ರೋಗಿ ಹೌದು ಅಥವಾ ಇಲ್ಲ ಎನ್ನುತ್ತಾರೆ. ಊಹೆಯ ಮೇಲೆ ಏನೂ ಕಳುಹಿಸುವುದಿಲ್ಲ."],
      ["ವೈದ್ಯರಿಗೆ ಇಂಗ್ಲಿಷ್ ವರದಿ", "ವೈದ್ಯರು ರೋಗಿಯ ಮಾತನ್ನು ಇಂಗ್ಲಿಷ್ ಅನುವಾದದ ಪಕ್ಕದಲ್ಲಿ ಓದುತ್ತಾರೆ. ಎಚ್ಚರಿಕೆಯ ಲಕ್ಷಣ ಇದ್ದರೆ ಎಚ್ಚರಿಕೆ ಬರುತ್ತದೆ, ರೋಗಿಗೆ ಇಂದೇ ಬನ್ನಿ ಎಂದು ತಕ್ಷಣ ಹೇಳುತ್ತದೆ."],
      ["ಪ್ರತಿ ಉತ್ತರ ವೈದ್ಯರಿಂದಲೇ", "ಸಣ್ಣ ತೊಂದರೆಗೆ ವೈದ್ಯರ ಮಾದರಿಯ ಪರಿಹಾರ, ವೈದ್ಯರು ಒಪ್ಪಿದ ನಂತರವೇ. ಉಳಿದದ್ದಕ್ಕೆ ವೈದ್ಯರ ಉತ್ತರ, ಅನುವಾದಿಸಿ. CareVoice ರೋಗ ನಿರ್ಣಯ ಮಾಡುವುದಿಲ್ಲ."],
      ["ಎಲ್ಲರಿಗೂ ದಾಖಲೆ", "ಪ್ರತಿ ಸಂದೇಶ, ಉತ್ತರ ಮತ್ತು ಎಚ್ಚರಿಕೆಗೆ ಸಮಯ ದಾಖಲಾಗುತ್ತದೆ. “ನಮಗೆ ಯಾರೂ ಹೇಳಲಿಲ್ಲ” ಎನ್ನುವ ಹಾಗಿಲ್ಲ."],
    ]),
    endTitle: "ನೀವೇ ಪ್ರಯತ್ನಿಸಿ",
    endBody: "ಇಲ್ಲಿರುವುದೆಲ್ಲ ಈ ಡೆಮೊದಲ್ಲಿ ಕೆಲಸ ಮಾಡುತ್ತದೆ, ಕಾಲ್ಪನಿಕ ರೋಗಿಗಳೊಂದಿಗೆ.",
    tryDoctor: "ವೈದ್ಯರ ಭಾಗ ನೋಡಿ",
    tryPatient: "ರೋಗಿಯ ಭಾಗ ನೋಡಿ",
    languageLabel: "ಭಾಷೆ",
  },
  hi: {
    story: SUNITA,
    eyebrow: "यह कैसे काम करता है",
    title: "एक बोले गए वाक्य से घर पर सुरक्षित रिकवरी तक",
    intro: "सी-सेक्शन के बाद घर जा रहीं 29 साल की सुनीता के साथ चलिए।",
    scroll: "शुरू करने के लिए नीचे स्क्रॉल करें",
    stepOf: (n, total) => `${total} में से चरण ${n}`,
    actors: { doctor: "डॉक्टर", patient: "मरीज़ और देखभाल करने वाले", carevoice: "CareVoice" },
    notes: {
      oneSentence: "एक वाक्य। लगभग दस सेकंड।",
      carer: "वही कार्ड देखभाल करने वाले के फ़ोन पर भी",
      understood: "समझ लिया, डॉक्टर की सूची में",
      heardAtOnce: "मरीज़ को तुरंत सुनाई देता है:",
    },
    steps: withScenes([
      ["डॉक्टर एक बार बोलते हैं", "हर बार वही बात दोहरानी नहीं पड़ती। डॉक्टर एक वाक्य बोलते हैं: मरीज़ कौन है, कौन सा ऑपरेशन, कोई और निर्देश, और मरीज़ की भाषा।"],
      ["भेजने से पहले जाँच", "CareVoice डॉक्टर के अपने टेम्पलेट से कार्ड भरता है। बिना खुराक की दवा जैसी अस्पष्ट बात पीली हो जाती है और कार्ड नहीं जाता। खुराक कभी अंदाज़े से नहीं भरी जाती।"],
      ["मरीज़ अपनी भाषा में सुनती हैं", "कार्ड मरीज़ और देखभाल करने वाले के फ़ोन पर आता है, ख़तरे के लक्षण सबसे पहले। जितनी बार चाहें सुन सकते हैं।"],
      ["समझने का सबूत", "CareVoice पूछता है कि अस्पताल कब आना है, और मरीज़ बोलकर जवाब देती हैं। छूटे हुए लक्षण फिर से समझाए जाते हैं।"],
      ["सही दिन पर याद दिलाना", "डॉक्टर के टेम्पलेट में तय दिनों पर मरीज़ को याद दिलाया जाता है, और पूछा जाता है कि वे कैसी हैं।"],
      ["बोलकर तकलीफ़ बताना", "मरीज़ बड़ा माइक दबाकर अपने ढंग से बोलती हैं, भाषाएँ मिलाकर भी। CareVoice जो समझा वह सुनाता है, और वे हाँ या नहीं कहती हैं। अंदाज़े पर कुछ नहीं भेजा जाता।"],
      ["डॉक्टर को अंग्रेज़ी रिपोर्ट", "डॉक्टर मरीज़ के अपने शब्द अंग्रेज़ी अनुवाद के साथ पढ़ते हैं। ख़तरे का लक्षण हो तो अलर्ट आता है, और मरीज़ को तुरंत आज ही आने को कहा जाता है।"],
      ["हर जवाब डॉक्टर से ही", "छोटी तकलीफ़ के लिए डॉक्टर के टेम्पलेट का उपाय, डॉक्टर की मंज़ूरी के बाद ही। बाकी के लिए डॉक्टर का जवाब, अनुवाद के साथ। CareVoice कभी बीमारी नहीं बताता।"],
      ["सबके पास रिकॉर्ड", "हर संदेश, जवाब और अलर्ट का समय दर्ज होता है। अब कोई नहीं कह सकता कि “हमें बताया ही नहीं गया”।"],
    ]),
    endTitle: "ख़ुद आज़माइए",
    endBody: "यहाँ दिखाया सब कुछ इस डेमो में काम करता है, काल्पनिक मरीज़ों के साथ।",
    tryDoctor: "डॉक्टर वाला हिस्सा देखें",
    tryPatient: "मरीज़ वाला हिस्सा देखें",
    languageLabel: "भाषा",
  },
  ta: {
    story: MURUGAN,
    eyebrow: "இது எப்படி வேலை செய்கிறது",
    title: "ஒரு வாக்கியத்திலிருந்து வீட்டில் பாதுகாப்பான குணமடைதல் வரை",
    intro: "கண்புரை அறுவை சிகிச்சைக்குப் பிறகு வீடு திரும்பும் 55 வயது முருகனுடன் வாருங்கள்.",
    scroll: "தொடங்க கீழே உருட்டுங்கள்",
    stepOf: (n, total) => `${total} இல் படி ${n}`,
    actors: { doctor: "மருத்துவர்", patient: "நோயாளி மற்றும் பராமரிப்பாளர்", carevoice: "CareVoice" },
    notes: {
      oneSentence: "ஒரே வாக்கியம். சுமார் பத்து வினாடி.",
      carer: "அதே அட்டை பராமரிப்பாளர் போனுக்கும் வரும்",
      understood: "புரிந்தது, மருத்துவர் பட்டியலில்",
      heardAtOnce: "நோயாளிக்கு உடனே கேட்கும்:",
    },
    steps: withScenes([
      ["மருத்துவர் ஒருமுறை பேசுகிறார்", "அதே விளக்கத்தை மீண்டும் மீண்டும் சொல்ல வேண்டாம். மருத்துவர் ஒரு வாக்கியம் சொல்கிறார்: நோயாளி யார், என்ன அறுவை சிகிச்சை, கூடுதல் அறிவுரை, நோயாளியின் மொழி."],
      ["அனுப்பும் முன் சரிபார்ப்பு", "CareVoice மருத்துவரின் சொந்த மாதிரியை நிரப்புகிறது. அளவு இல்லாத மருந்து போன்ற தெளிவில்லாதவை மஞ்சளாகி, அனுப்ப முடியாது. அளவை ஒருபோதும் ஊகிப்பதில்லை."],
      ["நோயாளி தன் மொழியிலேயே கேட்கிறார்", "அட்டை நோயாளி மற்றும் பராமரிப்பாளர் போனுக்கு வருகிறது, எச்சரிக்கை அறிகுறிகள் முதலில். எத்தனை முறை வேண்டுமானாலும் கேட்கலாம்."],
      ["புரிந்தது என்பதற்கான சான்று", "எப்போது மருத்துவமனைக்கு வர வேண்டும் என்று CareVoice கேட்கிறது, நோயாளி பேசியே பதில் சொல்கிறார். விடுபட்ட அறிகுறிகள் மீண்டும் விளக்கப்படும்."],
      ["சரியான நாளில் நினைவூட்டல்", "மருத்துவரின் மாதிரியில் உள்ள நாட்களில் நோயாளிக்கு நினைவூட்டல் கேட்கும், எப்படி இருக்கிறீர்கள் என்றும் கேட்கும்."],
      ["பேசியே பிரச்சனையைச் சொல்வது", "நோயாளி பெரிய மைக்கைத் தட்டி இயல்பாகப் பேசுகிறார். CareVoice தான் புரிந்ததைத் திரும்பச் சொல்கிறது, நோயாளி ஆம் அல்லது இல்லை என்கிறார். ஊகத்தில் எதுவும் அனுப்பப்படாது."],
      ["மருத்துவருக்கு ஆங்கில அறிக்கை", "மருத்துவர் நோயாளியின் சொந்த வார்த்தைகளை ஆங்கில மொழிபெயர்ப்புடன் படிக்கிறார். எச்சரிக்கை அறிகுறி இருந்தால் எச்சரிக்கை வரும், நோயாளிக்கு இன்றே வாருங்கள் என்று உடனே சொல்லப்படும்."],
      ["ஒவ்வொரு பதிலும் மருத்துவரிடமிருந்தே", "சிறு பிரச்சனைக்கு மருத்துவரின் மாதிரியிலுள்ள தீர்வு, மருத்துவர் ஒப்புதலுக்குப் பிறகே. மற்றவற்றுக்கு மருத்துவரின் பதில், மொழிபெயர்த்து. CareVoice நோயைக் கண்டறிவதில்லை."],
      ["எல்லோருக்கும் பதிவு", "ஒவ்வொரு செய்தி, பதில், எச்சரிக்கைக்கும் நேரம் பதிவாகிறது. “எங்களுக்கு யாரும் சொல்லவில்லை” என்று இனி இல்லை."],
    ]),
    endTitle: "நீங்களே முயற்சி செய்யுங்கள்",
    endBody: "இங்கே உள்ள அனைத்தும் இந்த டெமோவில் வேலை செய்யும், கற்பனை நோயாளிகளுடன்.",
    tryDoctor: "மருத்துவர் பக்கம் பாருங்கள்",
    tryPatient: "நோயாளி பக்கம் பாருங்கள்",
    languageLabel: "மொழி",
  },
};
