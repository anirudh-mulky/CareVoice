/** Plain-language reasons for each unclear field the server reports. */
export function unclearReason(field: string): string {
  if (field.startsWith("extra_instructions"))
    return "Say or type the exact dose and how often.";
  return (
    {
      patient_name: "Add the patient's name.",
      age: "Add the patient's age.",
      template_name: "Choose a template.",
      language: "Choose the patient's language.",
      carer_phone: "Check the phone number (10 digits).",
      patient_phone: "Check the phone number (10 digits).",
      allergies: "Record the allergies, or tick No known allergies.",
    }[field] ?? "Please check this."
  );
}

export function isUnclear(unclear: string[], field: string): boolean {
  return unclear.includes(field);
}

const EXTRA = /^extra_instructions\[(\d+)\]$/;

/**
 * An instruction was removed: the yellow marks and hints of the lines below it move up with
 * them, and the removed line's mark goes. They are keyed by position ("extra_instructions[3]"),
 * so without this the mark stayed put and landed on the next line.
 */
export function afterRemovingExtra<H>(
  unclear: string[],
  hints: Record<string, H>,
  removed: number,
): { unclear: string[]; hints: Record<string, H> } {
  const moved = (field: string): string | null => {
    const m = EXTRA.exec(field);
    if (!m) return field;
    const i = Number(m[1]);
    if (i === removed) return null;
    return i > removed ? `extra_instructions[${i - 1}]` : field;
  };
  const nextHints: Record<string, H> = {};
  for (const [field, hint] of Object.entries(hints)) {
    const to = moved(field);
    if (to) nextHints[to] = hint;
  }
  return {
    unclear: unclear.map(moved).filter((f): f is string => f !== null),
    hints: nextHints,
  };
}
