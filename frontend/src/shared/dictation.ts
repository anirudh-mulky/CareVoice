import type { Lang } from "./languages";

/**
 * Turns what someone said into what a form field expects: digits for a phone or code, a number
 * for an age, "priya at hospital dot in" for an email, "8 pm" for a time, or one option of a
 * list. Each returns null when the speech does not fit, so the field is never filled with a guess.
 */

/** Native digits (०-९, ೦-೯, ௦-௯) as ASCII, so "६८" reads as 68. */
const DIGIT_ZEROS = [0x0966, 0x0ce6, 0x0be6, 0x0ae6, 0x09e6, 0x0c66, 0x0d66];

function asciiDigits(text: string): string {
  return text.replace(/[०-९೦-೯௦-௯૦-૯০-৯౦-౯൦-൯]/g, (ch) => {
    const code = ch.charCodeAt(0);
    const zero = DIGIT_ZEROS.find((z) => code >= z && code <= z + 9) ?? code;
    return String(code - zero);
  });
}

function clean(text: string): string {
  return asciiDigits(text.normalize("NFC").toLowerCase()).replace(/\s+/g, " ").trim();
}

/** Spoken single digits (English and romanised Hindi), as browsers sometimes write them. */
const DIGIT_WORDS: Record<string, string> = {
  zero: "0", oh: "0", o: "0", shunya: "0", sunya: "0",
  one: "1", ek: "1",
  two: "2", do: "2",
  three: "3", teen: "3", tin: "3",
  four: "4", char: "4", chaar: "4",
  five: "5", paanch: "5", panch: "5",
  six: "6", chhe: "6", che: "6", chh: "6",
  seven: "7", saat: "7", sat: "7",
  eight: "8", aath: "8", ath: "8",
  nine: "9", nau: "9", no: "9",
};

/** "nine eight double four 5" -> "98445". Every digit spoken, in order; null if none. */
export function toDigits(spoken: string): string | null {
  const words = clean(spoken).replace(/[^\p{L}\p{N}]+/gu, " ").split(" ").filter(Boolean);
  let out = "";
  let repeat = 1;
  for (const word of words) {
    if (word === "double") { repeat = 2; continue; }
    if (word === "triple") { repeat = 3; continue; }
    const digits = /^\d+$/.test(word) ? word : DIGIT_WORDS[word];
    if (digits === undefined) continue;
    out += repeat > 1 && digits.length === 1 ? digits.repeat(repeat) : digits;
    repeat = 1;
  }
  return out || null;
}

const UNITS: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17,
  eighteen: 18, nineteen: 19,
};
const TENS: Record<string, number> = {
  twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
};

/** English number words in a sentence become digits: "sixty eight years" -> "68 years". */
function numbersInWords(text: string): string {
  const words = text.split(" ");
  const out: string[] = [];
  let value: number | null = null;
  const flush = () => {
    if (value !== null) out.push(String(value));
    value = null;
  };
  for (const word of words) {
    if (word in TENS) {
      flush();
      value = TENS[word]!;
    } else if (word in UNITS) {
      const unit = UNITS[word]!;
      if (value !== null && value % 10 === 0 && value >= 20 && unit < 10) value += unit;
      else {
        flush();
        value = unit;
      }
    } else if (word === "hundred" && value !== null) {
      value *= 100;
    } else if (word === "and" && value !== null && value >= 100) {
      continue;
    } else {
      flush();
      out.push(word);
    }
  }
  flush();
  return out.join(" ");
}

/** The first whole number said: "68", "sixty eight", "day 3" -> "3". Null if none. */
export function toNumber(spoken: string): string | null {
  const text = numbersInWords(clean(spoken).replace(/[^\p{L}\p{N}]+/gu, " "));
  return text.match(/\d+/)?.[0] ?? null;
}

/** "Priya at hospital dot in" -> "priya@hospital.in". Null unless it looks like an email. */
export function toEmail(spoken: string): string | null {
  const email = clean(spoken)
    .replace(/\s+at the rate( of)?\s+/g, "@")
    .replace(/\s+at\s+/g, "@")
    .replace(/\s+(dot|point)\s+/g, ".")
    .replace(/\s*(underscore)\s*/g, "_")
    .replace(/\s*(dash|hyphen)\s*/g, "-")
    .replace(/\s+/g, "")
    .replace(/\.+$/, "");
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) ? email : null;
}

/** "8 pm", "half past seven", "20:30", "9 in the morning" -> "HH:MM" (24 h). Null if no time. */
export function toTime(spoken: string): string | null {
  let text = clean(spoken)
    .replace(/\ba\.? ?m\b\.?/g, "am")
    .replace(/\bp\.? ?m\b\.?/g, "pm");
  if (/\bnoon\b/.test(text) && !/\d/.test(text)) return "12:00";
  if (/\bmidnight\b/.test(text) && !/\d/.test(text)) return "00:00";
  text = numbersInWords(text.replace(/[^\p{L}\p{N}:.]+/gu, " "));
  let half = false;
  let quarterPast = false;
  if (/\bhalf past\b/.test(text)) half = true;
  if (/\bquarter past\b/.test(text)) quarterPast = true;
  const m = text.match(/(\d{1,2})(?:\s*[:.]\s*|\s+)?(\d{2})?/);
  if (!m) return null;
  let hour = Number(m[1]);
  const minute = m[2] !== undefined ? Number(m[2]) : half ? 30 : quarterPast ? 15 : 0;
  const pm = /\b(pm|evening|night|afternoon)\b/.test(text);
  const am = /\b(am|morning)\b/.test(text);
  if (pm && hour < 12) hour += 12;
  if (am && hour === 12) hour = 0;
  if (hour > 23 || minute > 59) return null;
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

export type SpokenOption = { value: string; labels: string[] };

const plain = (s: string) => clean(s).replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim();

/**
 * Which option was named: "Cataract surgery", "the right eye", "cataract". Null when nothing
 * fits, or when two different options were named ("left and right"): ask again, never guess.
 */
export function matchOption(spoken: string, options: SpokenOption[]): string | null {
  const said = plain(spoken);
  if (!said) return null;
  const padded = ` ${said} `;

  // 1. Option names heard whole in the speech. A longer name wins over one it contains
  //    ("c section emergency" over "c section").
  const heard: { value: string; label: string }[] = [];
  for (const option of options) {
    for (const label of option.labels) {
      const l = plain(label);
      if (l && padded.includes(` ${l} `)) heard.push({ value: option.value, label: l });
    }
  }
  const kept = heard.filter((h) => !heard.some((o) => o.value !== h.value && o.label.length > h.label.length && o.label.includes(h.label)));
  const values = new Set(kept.map((h) => h.value));
  if (values.size === 1) return [...values][0]!;
  if (values.size > 1) return null;

  // 2. A short answer that is part of exactly one option's name ("cataract").
  if (said.length < 3) return null;
  const partial = new Set(
    options.filter((o) => o.labels.some((label) => ` ${plain(label)} `.includes(padded))).map((o) => o.value),
  );
  return partial.size === 1 ? [...partial][0]! : null;
}

/** Ways people name each language: in English, in its own script, and as staff say it in
 * Hindi, Kannada or Tamil (the label in its own script is matched as well). */
export const LANGUAGE_NAMES: Record<Lang, string[]> = {
  en: ["english", "angrezi", "ಇಂಗ್ಲಿಷ್", "अंग्रेजी", "अंग्रेज़ी", "इंग्लिश", "ஆங்கிலம்"],
  hi: ["hindi", "हिंदी", "हिन्दी", "ಹಿಂದಿ", "இந்தி", "ஹிந்தி"],
  bn: ["bengali", "bangla", "বাংলা", "बंगाली", "बांग्ला", "ಬಂಗಾಳಿ", "வங்காளம்"],
  te: ["telugu", "తెలుగు", "तेलुगु", "ತೆಲುಗು", "தெலுங்கு"],
  mr: ["marathi", "मराठी", "ಮರಾಠಿ", "மராத்தி"],
  ta: ["tamil", "தமிழ்", "तमिल", "ತಮಿಳು"],
  gu: ["gujarati", "ગુજરાતી", "गुजराती", "ಗುಜರಾತಿ", "குஜராத்தி"],
  kn: ["kannada", "ಕನ್ನಡ", "कन्नड़", "कन्नड", "கன்னடம்"],
  ml: ["malayalam", "മലയാളം", "मलयालम", "ಮಲಯಾಳಂ", "மலையாளம்"],
  or: ["odia", "oriya", "ଓଡ଼ିଆ", "ओड़िया", "उड़िया", "ಒಡಿಯಾ", "ஒடியா"],
  pa: ["punjabi", "panjabi", "ਪੰਜਾਬੀ", "पंजाबी", "ಪಂಜಾಬಿ", "பஞ்சாபி"],
  ur: ["urdu", "اردو", "उर्दू", "ಉರ್ದು", "உருது"],
  as: ["assamese", "asamiya", "অসমীয়া", "असमिया", "ಅಸ್ಸಾಮಿ", "அசாமி"],
  mai: ["maithili", "मैथिली", "ಮೈಥಿಲಿ", "மைதிலி"],
  sat: ["santali", "santhali", "ᱥᱟᱱᱛᱟᱲᱤ", "संथाली", "ಸಂತಾಲಿ", "சந்தாலி"],
  ks: ["kashmiri", "koshur", "کٲشُر", "कश्मीरी", "ಕಾಶ್ಮೀರಿ", "காஷ்மீரி"],
  ne: ["nepali", "नेपाली", "ನೇಪಾಳಿ", "நேபாளி"],
  sd: ["sindhi", "سنڌي", "सिंधी", "ಸಿಂಧಿ", "சிந்தி"],
  doi: ["dogri", "डोगरी", "ಡೋಗ್ರಿ", "டோக்ரி"],
  kok: ["konkani", "कोंकणी", "ಕೊಂಕಣಿ", "கொங்கணி"],
  mni: ["manipuri", "meitei", "meiteilon", "মৈতৈলোন্", "ꯃꯤꯇꯩꯂꯣꯟ", "मणिपुरी", "ಮಣಿಪುರಿ", "மணிப்புரி"],
  brx: ["bodo", "boro", "बर'", "बोडो", "ಬೋಡೋ", "போடோ"],
  sa: ["sanskrit", "संस्कृतम्", "संस्कृत", "ಸಂಸ್ಕೃತ", "சமஸ்கிருதம்"],
};
