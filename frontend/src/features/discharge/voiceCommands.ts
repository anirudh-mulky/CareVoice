import type { DischargeCard, TemplateOption } from "@/shared/api/client";
import { LANGUAGE_NAMES, matchOption, toDigits, toNumber } from "@/shared/dictation";
import { LANG_CODES, LANGUAGES } from "@/shared/languages";

export const SIDES = [
  { value: "right", labels: ["right", "right eye", "right side", "daayan", "daahina"] },
  { value: "left", labels: ["left", "left eye", "left side", "baayan"] },
  { value: "both", labels: ["both", "both eyes", "both sides"] },
  { value: "", labels: ["not applicable", "none", "no side", "neither"] },
];

export const LANGUAGE_OPTIONS = LANG_CODES.map((code) => ({
  value: code,
  labels: [LANGUAGES[code].label, ...LANGUAGE_NAMES[code]],
}));

/** "98450 12345" or "plus nine one ..." -> "+91 98450 12345"; null unless 10 digits are heard. */
export function spokenPhone(spoken: string): string | null {
  const digits = toDigits(spoken)?.replace(/^(91|0)(?=\d{10}$)/, "");
  return digits && digits.length === 10 ? `+91 ${digits.slice(0, 5)} ${digits.slice(5)}` : null;
}

type Key =
  | "no_allergies"
  | "carer_phone"
  | "patient_phone"
  | "name"
  | "age"
  | "template"
  | "side"
  | "language"
  | "diagnosis"
  | "allergies"
  | "conditions"
  | "instruction"
  | "bed"
  | "uhid";

/** Words that name a field. Earlier entries win when two start at the same place. */
const KEYWORDS: [Key, RegExp][] = [
  ["no_allergies", /\bno (?:known )?allerg(?:y|ies)\b/g],
  [
    "carer_phone",
    /\b(?:carer|caregiver|care giver|attendant|relative|son|daughter|wife|husband)(?:'s)? (?:phone|mobile|contact|number)(?: number)?\b/g,
  ],
  ["patient_phone", /\b(?:patient(?:'s)? )?(?:phone|mobile|contact)(?: number)?\b|\bpatient(?:'s)? number\b/g],
  ["name", /\b(?:patient(?:'s)? )?name\b/g],
  ["age", /\bage[ds]?\b/g],
  ["template", /\btemplate\b/g],
  ["side", /\bside\b/g],
  ["language", /\blanguage\b|\bspeaks\b/g],
  ["diagnosis", /\bdiagnosis\b|\bprocedure\b/g],
  ["allergies", /\b(?:allerg(?:y|ies)|allergic)(?: to)?\b/g],
  ["conditions", /\bconditions?\b/g],
  ["instruction", /\b(?:add (?:an |another |the )?)?(?:extra )?instructions?\b/g],
  ["bed", /\bbed(?: number)?\b/g],
  ["uhid", /\bu ?h ?i ?d\b/g],
];

/** What each change is called in the mic's bubble, and the field to show. */
const FIELD: Record<Exclude<Key, "no_allergies" | "instruction">, { id: string; label: string }> = {
  name: { id: "patient_name", label: "Name" },
  age: { id: "age", label: "Age" },
  template: { id: "template", label: "Template" },
  side: { id: "side", label: "Side" },
  language: { id: "language", label: "Language" },
  carer_phone: { id: "carer_phone", label: "Carer's phone" },
  patient_phone: { id: "patient_phone", label: "Patient's phone" },
  diagnosis: { id: "diagnosis", label: "Diagnosis" },
  allergies: { id: "allergies", label: "Allergies" },
  conditions: { id: "conditions", label: "Conditions" },
  bed: { id: "bed", label: "Bed" },
  uhid: { id: "uhid", label: "UHID" },
};

export type SpokenChange = { id: string; label: string; value: string };
export type SpokenEdit = { card: DischargeCard; changes: SpokenChange[]; missed: string[] };

const LEAD = /^(?:\s|[:=,-]|\bis\b|\bare\b|\bas\b|\bto\b|\bbe\b|\bshould be\b|\bchange(?:d)? to\b|\bset to\b|\bof\b|\bthe\b)+/i;
const TRAIL = /(?:\s|[,;.!?।]|\band\b|\bthen\b|\balso\b|\bplease\b)+$/i;
const tidy = (s: string) => s.replace(LEAD, "").replace(TRAIL, "").trim();

/** "72, sorry 73" -> "73"; "not left, right eye" -> "right eye": the doctor's last word wins. */
const CORRECTION = /\b(?:sorry|i mean|no wait|no no|correction)\b[,.]?/gi;
function corrected(value: string): string {
  const pieces = value.split(CORRECTION).map(tidy).filter(Boolean);
  const last = pieces.at(-1) ?? "";
  const not = /^not\s+[^,]+,\s*(.+)$/i.exec(last);
  return not ? tidy(not[1]!) : last;
}

/** "he is seventy two years old" -> "age seventy two", so the age is not lost. */
const YEARS_OLD = /\b(\d{1,3}|[a-z]+(?:[ -][a-z]+)?) years? old\b/gi;

type ListKey = "allergies" | "conditions" | "extra_instructions";
const LIST_WORD: [RegExp, ListKey, string][] = [
  [/^allerg(?:y|ies)$/i, "allergies", "Allergies"],
  [/^conditions?$/i, "conditions", "Conditions"],
  [/^instructions?$/i, "extra_instructions", "Instructions"],
];
const REMOVE_VERB = "(?:remove|delete|take off|take out|drop|strike off|clear)";
const LIST_NOUN = "(allerg(?:y|ies)|conditions?|instructions?)";
// "remove sulfa from the allergies", "delete diabetes from conditions"
const REMOVE_FROM = new RegExp(
  `\\b${REMOVE_VERB}\\s+(.+?)\\s+(?:from|in|off)\\s+(?:the\\s+)?(?:list of\\s+)?${LIST_NOUN}\\b`,
  "i",
);
// "remove the allergy", "remove all allergies", "delete instruction 2", "remove the allergy sulfa"
const REMOVE_NAMED = new RegExp(
  `\\b${REMOVE_VERB}\\s+(?:the\\s+)?(all\\s+(?:the\\s+)?)?${LIST_NOUN}\\b(?:\\s+(?:number\\s+)?(.+))?`,
  "i",
);

/** Take what the doctor named off one list. Never guesses: an unknown item is reported. */
function removeFrom(
  list: string[] | null | undefined,
  said: string,
  all: boolean,
): { list: string[]; ok: boolean } {
  const items_ = [...(list ?? [])];
  if (all) return { list: [], ok: items_.length > 0 };
  const what = corrected(said);
  if (!what) return items_.length === 1 ? { list: [], ok: true } : { list: items_, ok: false };
  const n = toNumber(what);
  if (n !== null && /^\s*[\w-]+\s*$/.test(what)) {
    const i = Number(n) - 1; // "instruction 2" is the second one
    return i >= 0 && i < items_.length
      ? { list: items_.filter((_, j) => j !== i), ok: true }
      : { list: items_, ok: false };
  }
  let ok = true;
  let out = items_;
  for (const word of items(what)) {
    const w = word.toLowerCase();
    const hit = out.filter((x) => x.toLowerCase().includes(w) || w.includes(x.toLowerCase()));
    if (hit.length !== 1) ok = false; // not there, or matches more than one: leave it alone
    else out = out.filter((x) => x !== hit[0]);
  }
  return { list: out, ok };
}
const items = (s: string) =>
  s
    .split(/\s*(?:,|;|\band\b)\s*/i)
    .map((x) => x.trim())
    .filter(Boolean);
const addTo = (list: string[] | null | undefined, more: string[]) => {
  const out = [...(list ?? [])];
  for (const m of more) if (!out.some((o) => o.toLowerCase() === m.toLowerCase())) out.push(m);
  return out;
};

/** Every field named in the sentence, with the words that follow it. */
function segments(text: string): { key: Key; value: string }[] {
  const lower = text.toLowerCase();
  const found: { key: Key; start: number; end: number }[] = [];
  for (const [key, re] of KEYWORDS) {
    for (const m of lower.matchAll(re)) {
      const start = m.index;
      const end = start + m[0].length;
      if (found.some((f) => start < f.end && end > f.start)) continue; // an earlier word owns it
      found.push({ key, start, end });
    }
  }
  found.sort((a, b) => a.start - b.start);
  const out: { key: Key; value: string }[] = [];
  for (let i = 0; i < found.length; i++) {
    const f = found[i]!;
    // An instruction is free text: it runs to the end ("watch for side effects" is not the Side).
    const until = f.key === "instruction" ? text.length : (found[i + 1]?.start ?? text.length);
    out.push({ key: f.key, value: tidy(text.slice(f.end, until)) });
    if (f.key === "instruction") break;
  }
  return out;
}

/**
 * What the doctor said -> the card with those fields changed. Only fields that were named (or a
 * side, language or template said on its own) change; anything that does not fit is reported as
 * missed and left alone, never guessed.
 */
export function applySpoken(spoken: string, card: DischargeCard, templates: TemplateOption[]): SpokenEdit {
  let text = spoken;
  const next: DischargeCard = { ...card };
  const changes: SpokenChange[] = [];
  const missed: string[] = [];
  const templateOptions = templates.map((t) => ({ value: t.id, labels: [t.name] }));
  const note = (key: keyof typeof FIELD, value: string) => changes.push({ ...FIELD[key], value });

  // Taking something off a list is said with a verb, not a field name: handle it first.
  const from = REMOVE_FROM.exec(text);
  const named = from ? null : REMOVE_NAMED.exec(text);
  const removal = from ?? named;
  if (removal) {
    const noun = removal[2]!;
    const said = from ? from[1]! : (named![3] ?? "");
    const all = Boolean(named?.[1]);
    const [, key, label] = LIST_WORD.find(([re]) => re.test(noun))!;
    const { list, ok } = removeFrom(next[key], said, all);
    if (ok) {
      next[key] = list;
      changes.push({ id: key, label, value: list.length ? list.join("; ") : "None" });
    } else missed.push(label.toLowerCase());
    // The rest of the sentence may still name other fields ("... and age 70").
    text = `${text.slice(0, removal.index)} ${text.slice(removal.index + removal[0].length)}`.trim();
  }
  text = text.replace(YEARS_OLD, "age $1");

  let parts = segments(text).map((p) =>
    p.key === "instruction" ? p : { ...p, value: corrected(p.value) },
  );
  if (parts.length === 0) {
    // No field named: a side, language or template said on its own ("left eye", "Hindi").
    const said = corrected(tidy(text));
    if (/\b(?:right|left|both) (?:eye|eyes|side|sides|knee|leg|arm|hand|hip|shoulder)\b/i.test(said))
      parts = [{ key: "side", value: said }];
    else if (matchOption(said, LANGUAGE_OPTIONS)) parts = [{ key: "language", value: said }];
    else if (matchOption(said, templateOptions)) parts = [{ key: "template", value: said }];
  }

  for (const { key, value } of parts) {
    switch (key) {
      case "name":
        if (value) {
          next.patient_name = value;
          note("name", value);
        } else missed.push("name");
        break;
      case "age": {
        const n = toNumber(value);
        if (n !== null && Number(n) <= 120) {
          next.age = Number(n);
          note("age", n);
        } else missed.push("age");
        break;
      }
      case "template": {
        const id = matchOption(value, templateOptions);
        const t = templates.find((o) => o.id === id);
        if (t) {
          next.template_id = t.id;
          next.template_name = t.name;
          note("template", t.name);
        } else missed.push("template");
        break;
      }
      case "side": {
        const side = matchOption(value, SIDES);
        if (side !== null) {
          next.side = (side || null) as DischargeCard["side"];
          note("side", side || "Not applicable");
        } else missed.push("side");
        break;
      }
      case "language": {
        const lang = matchOption(value, LANGUAGE_OPTIONS);
        if (lang) {
          next.language = lang;
          note("language", LANGUAGES[lang as keyof typeof LANGUAGES]?.label ?? lang);
        } else missed.push("language");
        break;
      }
      case "carer_phone":
      case "patient_phone": {
        const phone = spokenPhone(value);
        if (phone) {
          next[key] = phone;
          note(key, phone);
        } else missed.push(FIELD[key].label.toLowerCase());
        break;
      }
      case "diagnosis":
        if (value) {
          next.diagnosis = value;
          note("diagnosis", value);
        } else missed.push("diagnosis");
        break;
      case "no_allergies":
        next.allergies = [];
        note("allergies", "No known allergies");
        break;
      case "allergies": {
        const more = items(value);
        if (more.length) {
          next.allergies = addTo(next.allergies, more);
          note("allergies", next.allergies.join(", "));
        } else missed.push("allergies");
        break;
      }
      case "conditions": {
        const more = items(value);
        if (more.length) {
          next.conditions = addTo(next.conditions, more);
          note("conditions", next.conditions.join(", "));
        } else missed.push("conditions");
        break;
      }
      case "instruction":
        if (value) {
          const extras = [...(next.extra_instructions ?? []), value];
          next.extra_instructions = extras;
          changes.push({ id: `extra-${extras.length - 1}`, label: `Instruction ${extras.length}`, value });
        } else missed.push("instruction");
        break;
      case "bed":
        if (value) {
          next.bed = value.toUpperCase().slice(0, 10);
          note("bed", next.bed);
        } else missed.push("bed");
        break;
      case "uhid": {
        const id = value.replace(/[^\p{L}\p{N}]/gu, "").toUpperCase();
        if (id) {
          next.uhid = id;
          note("uhid", id);
        } else missed.push("UHID");
        break;
      }
    }
  }
  return { card: next, changes, missed };
}
