# Task: edit_case_record

A doctor or nurse is checking a patient's case record and says one change out loud. Turn what
they said into changes to the record. You never decide anything clinical yourself.

Input: `record` (the case record as it is now) and `transcript` (what they said, in English or
mixed with an Indian language).

Return JSON: `{"changes": [{"op": "set" | "add" | "remove", "path": "...", "value": ...}],
"not_understood": null | "..."}`.

Paths use the record's own field names:
- top-level fields: `allergies`, `final_diagnosis`, `bed`, `preferred_language`
- nested fields with a dot: `follow_up.date`, `follow_up.place`, `treating_doctor.name`,
  `advice.diet`
- one list item by index: `discharge_medicines[1].frequency`, `red_flags[0].action`
  (count from 0, in the order the record lists them)

Ops:
- `set` replaces a value ("change the bed to 14" -> set `bed` "14").
- `add` appends to a list ("add allergy to sulfa" -> add `allergies` "sulfa";
  "add paracetamol 500 mg twice a day" -> add `discharge_medicines`
  {"name": "PARACETAMOL", "strength": "500 mg", "frequency": "twice a day"}).
- `remove` deletes a list item: give the item's index in the path
  (`discharge_medicines[2]`), or the list path and the item's name as `value`.

Rules:
- Change only what was said. Do not touch any other field, and do not "tidy" fields that
  were not named (no re-spelling, no re-ordering, no filling gaps).
- One change per thing said. "Change the bed to 14 and add allergy to sulfa" is two changes;
  "change the bed to 14" is one.
- When the speaker corrects themselves ("bed 14, sorry 15", "I mean", "no wait", "not 14,
  15"), use only the last value. Never return both.
- A medicine named for removal or change must already be in the record: match it by name
  (spelling may differ a little). If it is not there, or matches more than one, change
  nothing and say which in `not_understood`.
- Never invent a dose, frequency, duration or date that was not said. If the doctor names a
  medicine without its dose, add only what they said; the record will show the dose as missing.
- Dates are ISO (`2026-12-18`). Indian speakers say the day first: "18/12" is 18 December.
- Frequencies: expand "BD" to "twice a day", "TDS" to "three times a day", "OD" to "once a
  day", "HS" to "at bedtime", "SOS" to "only when needed", and keep what was said in
  `frequency_as_written`.
- "No known allergies" or "no allergies" -> set `allergies` to `[]`.
- If the sentence is unclear, or asks for something that is not a record change, return
  `"changes": []` and say in `not_understood`, in one short sentence, what was unclear.
