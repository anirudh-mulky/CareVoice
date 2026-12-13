import type { DischargeCard } from "@/shared/api/client";
import { applySpoken } from "./voiceCommands";

const CARD: DischargeCard = {
  source: "dictation",
  allergy_checked: false,
  patient_name: "Ramesh",
  age: 68,
  template_id: "t-cat",
  template_name: "Cataract surgery",
  side: "right",
  language: "kn",
  carer_phone: null,
  extra_instructions: [],
};
const TEMPLATES = [
  { id: "t-cat", version: 1, name: "Cataract surgery", condition: "cataract", unchecked_languages: [] },
  { id: "t-cs", version: 1, name: "C-section", condition: "c-section", unchecked_languages: [] },
];
const say = (text: string, card: DischargeCard = CARD) => applySpoken(text, card, TEMPLATES);

test("one sentence changes every field it names, and nothing else", () => {
  const { card, changes, missed } = say(
    "Change the age to seventy two, language Tamil and carer phone nine eight four five zero one two three four five",
  );
  expect(card).toEqual({ ...CARD, age: 72, language: "ta", carer_phone: "+91 98450 12345" });
  expect(changes.map((c) => c.id)).toEqual(["age", "language", "carer_phone"]);
  expect(missed).toEqual([]);
});

test("names keep their spelling; dropdowns accept what doctors say", () => {
  expect(say("patient name is Lakshmi Devi").card.patient_name).toBe("Lakshmi Devi");
  expect(say("template c section").card).toMatchObject({ template_id: "t-cs", template_name: "C-section" });
  expect(say("side both eyes").card.side).toBe("both");
  expect(say("side not applicable").card.side).toBeNull();
});

test("a side, language or template said on its own is understood", () => {
  expect(say("left eye").card.side).toBe("left");
  expect(say("Hindi").card.language).toBe("hi");
  expect(say("C-section").card.template_id).toBe("t-cs");
});

test("allergies and conditions are added to; no known allergies empties them", () => {
  const withSulfa = say("allergic to sulfa and penicillin", { ...CARD, allergies: ["Iodine"] }).card;
  expect(withSulfa.allergies).toEqual(["Iodine", "sulfa", "penicillin"]);
  expect(say("no known allergies", withSulfa).card.allergies).toEqual([]);
  expect(say("conditions type 2 diabetes").card.conditions).toEqual(["type 2 diabetes"]);
});

test("an instruction is free text to the end, even when it says a field's name", () => {
  const { card, changes } = say("add instruction watch for side effects, and check sugar daily");
  expect(card.extra_instructions).toEqual(["watch for side effects, and check sugar daily"]);
  expect(card.side).toBe("right");
  expect(changes).toEqual([
    { id: "extra-0", label: "Instruction 1", value: "watch for side effects, and check sugar daily" },
  ]);
});

test("what does not fit is left alone and reported, never guessed", () => {
  const twoSides = say("side left and right");
  expect(twoSides.card).toEqual(CARD);
  expect(twoSides.missed).toEqual(["side"]);

  const shortPhone = say("carer phone nine eight four");
  expect(shortPhone.card.carer_phone).toBeNull();
  expect(shortPhone.missed).toEqual(["carer's phone"]);

  expect(say("age two hundred").missed).toEqual(["age"]);
  expect(say("the weather is nice").changes).toEqual([]);
});
