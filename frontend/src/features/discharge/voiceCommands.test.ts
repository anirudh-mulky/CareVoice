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

test("an age said as 'years old' is heard", () => {
  expect(say("make him seventy two years old").card).toEqual({ ...CARD, age: 72 });
  expect(say("the patient is 72 years old").card.age).toBe(72);
});

test("the doctor's correction wins, and only that field changes", () => {
  expect(say("change the age to 72 sorry 73").card).toEqual({ ...CARD, age: 73 });
  expect(say("name Ravi, I mean Ramesh Rao").card.patient_name).toBe("Ramesh Rao");
  expect(say("not left, right eye").card.side).toBe("right");
  // An instruction is the doctor's own words: nothing in it is treated as a correction.
  const kept = say("add instruction take it after food, sorry if it tastes bitter");
  expect(kept.card.extra_instructions).toEqual(["take it after food, sorry if it tastes bitter"]);
});

test("taking things off a list removes exactly what was named", () => {
  const card = {
    ...CARD,
    allergies: ["Sulfa drugs", "Penicillin"],
    conditions: ["Diabetes", "Hypertension"],
    extra_instructions: ["Check sugar daily", "Walk every evening"],
  };
  expect(say("remove sulfa from the allergies", card).card).toEqual({ ...card, allergies: ["Penicillin"] });
  expect(say("delete diabetes from conditions", card).card.conditions).toEqual(["Hypertension"]);
  expect(say("remove instruction 2", card).card.extra_instructions).toEqual(["Check sugar daily"]);
  expect(say("remove all allergies", card).card.allergies).toEqual([]);
  // The rest of the sentence still counts.
  expect(say("remove penicillin from allergies and age 70", card).card).toEqual({
    ...card,
    allergies: ["Sulfa drugs"],
    age: 70,
  });
});

test("a removal that does not match is reported, never guessed", () => {
  const card = { ...CARD, allergies: ["Sulfa drugs", "Penicillin"] };
  const notThere = say("remove aspirin from allergies", card);
  expect(notThere.card).toEqual(card);
  expect(notThere.missed).toEqual(["allergies"]);
  // Two allergies and none named: which one? Leave both.
  const which = say("remove the allergy", card);
  expect(which.card).toEqual(card);
  expect(which.missed).toEqual(["allergies"]);
  // One allergy: "remove the allergy" is clear.
  expect(say("remove the allergy", { ...CARD, allergies: ["Sulfa drugs"] }).card.allergies).toEqual([]);
});

test("the yellow marks follow the lines when one is removed", async () => {
  const { afterRemovingExtra } = await import("./unclear");
  const out = afterRemovingExtra(
    ["patient_name", "extra_instructions[0]", "extra_instructions[2]", "extra_instructions[3]"],
    { "extra_instructions[2]": "check dose", "extra_instructions[0]": "gone", allergies: "a" },
    0,
  );
  expect(out.unclear).toEqual(["patient_name", "extra_instructions[1]", "extra_instructions[2]"]);
  expect(out.hints).toEqual({ "extra_instructions[1]": "check dose", allergies: "a" });
});
