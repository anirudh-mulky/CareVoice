/**
 * Languages CareVoice speaks: English and India's 22 scheduled languages. Mirrors
 * backend/app/rules/languages.py (a backend test keeps them equal). Adding one = a row here,
 * src/i18n/<code>.json, and the backend row, lexicon and phrases.
 *
 * voice: the server (Sarvam) has its own voice for it. Most others are read by the voice of
 * a language with the same script (Maithili by Hindi, Assamese by Bengali: see `reader` in the
 * backend); Urdu, Kashmiri, Sindhi and Santali use the phone's own voice where it has one,
 * else are shown as text. rtl: written right to left.
 */
export const LANGUAGES = {
  en: { label: "English", name: "English", speech: "en-IN", voice: true },
  hi: { label: "हिंदी", name: "Hindi", speech: "hi-IN", voice: true },
  bn: { label: "বাংলা", name: "Bengali", speech: "bn-IN", voice: true },
  te: { label: "తెలుగు", name: "Telugu", speech: "te-IN", voice: true },
  mr: { label: "मराठी", name: "Marathi", speech: "mr-IN", voice: true },
  ta: { label: "தமிழ்", name: "Tamil", speech: "ta-IN", voice: true },
  gu: { label: "ગુજરાતી", name: "Gujarati", speech: "gu-IN", voice: true },
  kn: { label: "ಕನ್ನಡ", name: "Kannada", speech: "kn-IN", voice: true },
  ml: { label: "മലയാളം", name: "Malayalam", speech: "ml-IN", voice: true },
  or: { label: "ଓଡ଼ିଆ", name: "Odia", speech: "or-IN", voice: true },
  pa: { label: "ਪੰਜਾਬੀ", name: "Punjabi", speech: "pa-IN", voice: true },
  ur: { label: "اردو", name: "Urdu", speech: "ur-IN", voice: false, rtl: true },
  as: { label: "অসমীয়া", name: "Assamese", speech: "as-IN", voice: false },
  mai: { label: "मैथिली", name: "Maithili", speech: "mai-IN", voice: false },
  sat: { label: "ᱥᱟᱱᱛᱟᱲᱤ", name: "Santali", speech: "sat-IN", voice: false },
  ks: { label: "کٲشُر", name: "Kashmiri", speech: "ks-IN", voice: false, rtl: true },
  ne: { label: "नेपाली", name: "Nepali", speech: "ne-NP", voice: false },
  sd: { label: "سنڌي", name: "Sindhi", speech: "sd-IN", voice: false, rtl: true },
  doi: { label: "डोगरी", name: "Dogri", speech: "doi-IN", voice: false },
  kok: { label: "कोंकणी", name: "Konkani", speech: "kok-IN", voice: false },
  mni: { label: "মৈতৈলোন্", name: "Manipuri", speech: "mni-IN", voice: false },
  brx: { label: "बर'", name: "Bodo", speech: "brx-IN", voice: false },
  sa: { label: "संस्कृतम्", name: "Sanskrit", speech: "sa-IN", voice: false },
} as const;

export type Lang = keyof typeof LANGUAGES;

export const LANG_CODES = Object.keys(LANGUAGES) as Lang[];

export function isLang(value: string): value is Lang {
  return value in LANGUAGES;
}

/** "kn" -> "kn-IN" for the Web Speech API; unknown codes fall back to Indian English. */
export function speechCode(lang: string): string {
  const base = lang.split("-")[0]?.toLowerCase() ?? "en";
  return isLang(base) ? LANGUAGES[base].speech : LANGUAGES.en.speech;
}

/** Urdu, Kashmiri and Sindhi are written right to left. */
export function textDir(lang: string): "rtl" | "ltr" {
  const base = lang.split("-")[0]?.toLowerCase() ?? "en";
  return isLang(base) && "rtl" in LANGUAGES[base] ? "rtl" : "ltr";
}
