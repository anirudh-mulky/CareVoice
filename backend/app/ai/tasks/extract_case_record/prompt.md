Task: extract_case_record.
The INPUT holds the pages of one patient's hospital case sheet and discharge summary, each read from a phone photo or a PDF (so expect OCR noise), and the list of available templates. Each page's text is one item of "pages" with its page number "n". Return one CaseRecord for the whole admission, copying only what the pages say.

Rules for every field:
- Copy only what a page says. Never guess a dose, a date, an allergy, a lab value or a name. Leave a field empty (null, or an empty list) when no page shows it.
- provenance: for every field you fill, put its path and the page number it came from, e.g. {"patient_name": 1, "discharge_medicines[2]": 3, "follow_up": 4}. Paths are the field names below; list items use [i] (0-based).
- unclear_fields: add the path of every field you could read only partly or not with confidence, e.g. "discharge_medicines[1].dose", "allergies", "follow_up.date".
- Dates are ISO (2026-12-08). Indian pages write dates day first: 08/12/2026 is 8 December 2026. Keep the page's own wording in as_written where a field has one.
- hospital_name: leave null (the app fills it from the signed-in hospital).

Patient and episode: patient_name (without Mr/Mrs/Smt/Shri), age_years, dob, sex (male, female, other), guardian_name (from "S/o, D/o, W/o"), phone (+91 format), address, abha_number (14 digits), uhid and ip_number exactly as printed, admitted_at, discharged_at, ward, bed, mode_of_admission, referred_by, discharge_type (routine, lama for "left against medical advice", referred, absconded, death; routine when not said), scheme_id (PM-JAY or insurer id), mlc (true only if the page marks a medico-legal case).

Treating team: treating_doctor (name, designation, qualification, registration_no, council as printed; a line "Consultant: Dr. X" or "Unit: Dr. X" names the treating doctor), consultants, surgeon, anaesthetist, discharging_doctor.

History: reason_for_admission (one plain line), chief_complaints (complaint, duration_as_written: "Blurred vision RE x 6 months"), history_of_present_illness, past_history (condition, since, on_treatment; changes_care_at_home true for diabetes, hypertension, heart disease, asthma, epilepsy, kidney disease or blood thinners, false for the rest), past_surgical_history, drug_history (medicines taken before admission, with status continue, stop or changed when the page says), family_history, personal_history (diet veg, non_veg or eggetarian; smoking, alcohol, tobacco_chewing, sleep, appetite, bowel_bladder), obstetric_menstrual_history (only when present). allergies: each allergen named; an empty list for "No known drug allergies", "NKDA" or "Nil"; null when no page has an allergy line at all.

General examination: consciousness, built_nourishment. pallor, icterus, cyanosis, clubbing, lymphadenopathy, pedal_edema are each present, absent or not_recorded. Case sheets often list them as "P/I/C/C/L/E": a written "NAD", "-", "Nil" or "No" means absent; a "+" means present; leave not_recorded only when the page does not mention them.

Vitals: vitals_admission and vitals_discharge, each with pulse, bp_systolic and bp_diastolic (split "130/80" into 130 and 80), resp_rate, temperature with temp_unit (F or C; Indian wards usually write F), spo2 with spo2_note ("on room air" or "on O2"), grbs (bedside glucose, mg/dL), weight_kg, height_cm.

Systemic examination: cvs, rs, pa, cns, local_examination (eye, wound, limb), other_systems, in the page's own words ("S1 S2 heard, no murmur"). Do not normalise.

Investigations: one row per test and per date: kind (lab, imaging, ecg, other), name ("Hb", "HbA1c"), value and unit exactly as written, reference_range if printed, flag only if the page marks it (high, low, abnormal, normal; else none), date, impression for imaging and ECG. Serial values (day 1, day 3) are separate rows.

Diagnosis: provisional_diagnosis, final_diagnosis, secondary_diagnoses, icd10 (only if printed), procedures (name, date, side right, left or both, anaesthesia, findings), template_name (exactly one of the given template names whose condition matches the diagnosis or procedure, else null).

Course: course_in_hospital as written, treatment_given, complications, condition_at_discharge (stable, improved, unchanged or referred) and condition_at_discharge_text as written.

discharge_medicines: every medicine on discharge, one per item: name (the generic name as written, without Tab/Cap/Inj/E/D prefixes), brand if printed, form, strength, dose, route_site ("oral", "right eye"), frequency spelled out and frequency_as_written as printed (BD = twice a day, TDS = three times a day, QID = four times a day, OD = once a day, HS = at night, SOS = when needed, "1-0-1" = twice a day), timing (before_food, after_food, with_food, bedtime, none), duration_days (a number, or "until_review"), taper ("6 times a day for 1 week, then 4 times"), status (new, continue, changed, stop; "Stop" medicines are status stop). dose is the amount taken each time as printed: "1 drop", "2 puffs", "10 ml"; for a tablet or capsule printed with only its strength ("Tab Metformin 500 mg BD"), copy that strength into dose as well ("500 mg"). Never invent a dose or frequency: if one is missing or illegible, leave it null and add "discharge_medicines[i].dose" or ".frequency" to unclear_fields.

Advice and follow-up: advice.diet, advice.activity, advice.wound_or_local_care, advice.other, each one item per line, in the second person ("Do not lift heavy weights"). follow_up: date, place ("Eye OPD, Room 4"), doctor, tests_before ("Fasting sugar before review") and as_written.

red_flags: each warning sign the page lists that the patient can notice ("Sudden loss of vision", "Fever above 100 F") with what to do ("Come to casualty now"), source "page".

Contacts: hospital_phone, ward_phone, emergency_phone as printed; signed_by and signed_on if the summary is signed.
