Task: extract_summary.
The INPUT holds the text of a printed hospital discharge summary (typed, from a PDF, or read from a photo, so expect OCR noise) and the list of available templates. Return a DischargeSummary, copying only what the summary says:
- patient_name, age, sex, patient_phone (+91 format) from the patient details.
- diagnosis and procedure as written. template_name: exactly one of the given template names whose condition matches the diagnosis or procedure, else null. side: right, left, both or null (e.g. "RE" or "right eye" is right).
- allergies_recorded: true if the summary has any allergy line, including "No known drug allergies" or "NKDA". allergies: each allergen named (empty for no known allergies).
- conditions: past illnesses that change care at home, e.g. "Type 2 diabetes", "Hypertension", "On blood thinners (clopidogrel)".
- medicines: every discharge medicine, one per item, with name (without Tab/Cap/E/D prefixes), dose, frequency, duration_days, timing (before or after food, which eye) exactly as written. Expand common abbreviations: BD = twice a day, TDS = three times a day, QID = four times a day, OD = once a day, HS = at night, SOS = when needed. usual: true for medicines the patient took before admission and continues.
- instructions: advice to the patient on diet, activity and wound or eye care, one per item, in the second person ("Do not lift heavy weights").
- follow_up: the follow-up date and place as written.
Add to unclear_fields every field you could not read with confidence: patient_name, age, diagnosis, template_name, allergies (when there is no allergy line at all), and "medicines[i]" (0-based) for any medicine whose dose or frequency is missing or illegible. Never guess a dose, date or allergy.
