import { Check, Plus, X } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import type {
  DischargeCard,
  DischargeOut,
  TemplateOption,
} from "@/shared/api/client";
import {
  LANGUAGE_NAMES,
  matchOption,
  toDigits,
  toNumber,
} from "@/shared/dictation";
import { WithMic } from "@/shared/FieldMic";
import { LANG_CODES, LANGUAGES } from "@/shared/languages";
import { cn } from "@/shared/lib/utils";
import { Button } from "@/shared/ui/button";
import { getOrg, listConsultants } from "@/features/staff/api";
import { unclearReason } from "./unclear";

export type Hints = DischargeOut["hints"];

type Props = {
  card: DischargeCard;
  unclear: string[];
  hints?: Hints;
  templates: TemplateOption[];
  onChange: (card: DischargeCard) => void;
};

const SIDES = [
  {
    value: "right",
    labels: ["right", "right eye", "right side", "daayan", "daahina"],
  },
  { value: "left", labels: ["left", "left eye", "left side", "baayan"] },
  { value: "both", labels: ["both", "both eyes", "both sides"] },
  { value: "", labels: ["not applicable", "none", "no side", "neither"] },
];
const LANGUAGE_OPTIONS = LANG_CODES.map((code) => ({
  value: code,
  labels: [LANGUAGES[code].label, ...LANGUAGE_NAMES[code]],
}));

/** "98450 12345" or "plus nine one ..." -> "+91 98450 12345"; null unless 10 digits are heard. */
function spokenPhone(spoken: string): string | null {
  const digits = toDigits(spoken)?.replace(/^(91|0)(?=\d{10}$)/, "");
  return digits && digits.length === 10
    ? `+91 ${digits.slice(0, 5)} ${digits.slice(5)}`
    : null;
}

const input =
  "h-12 w-full rounded-xl border border-transparent bg-[oklch(0.965_0.004_90)] px-3.5 text-base outline-none transition-colors focus-visible:border-primary/40 focus-visible:bg-white focus-visible:ring-[3px] focus-visible:ring-ring/20";

/** One field; yellow with a reason when the server says it is unclear. */
function Field({
  id,
  label,
  field,
  unclear,
  hint,
  children,
  className,
}: {
  id: string;
  label: string;
  field: string;
  unclear: string[];
  hint?: string;
  children: ReactNode;
  className?: string;
}) {
  const flagged = unclear.includes(field);
  return (
    <div
      data-unclear={flagged || undefined}
      className={cn(
        "flex flex-col gap-1.5 rounded-2xl p-2",
        flagged && "bg-amber-50 ring-2 ring-amber-300",
        className,
      )}
    >
      <label
        htmlFor={id}
        className="px-0.5 text-[13.5px] font-medium text-foreground/70"
      >
        {label}
      </label>
      {children}
      {flagged && (
        <p id={`${id}-why`} className="text-sm font-medium text-amber-900">
          {hint ?? unclearReason(field)}
        </p>
      )}
    </div>
  );
}

/** The editable discharge card. Every change goes to the server, which decides what is unclear. */
export function DischargeCardForm({
  card,
  unclear,
  hints = {},
  templates,
  onChange,
}: Props) {
  // While typing, an emptied allergy field stays editable (it is not "no known allergies").
  const [allergyTyping, setAllergyTyping] = useState(false);
  const set = <K extends keyof DischargeCard>(
    key: K,
    value: DischargeCard[K],
  ) => onChange({ ...card, [key]: value });
  const extras = card.extra_instructions ?? [];
  const setExtra = (i: number, value: string) =>
    set(
      "extra_instructions",
      extras.map((e, j) => (j === i ? value : e)),
    );

  return (
    <div className="grid gap-2 sm:grid-cols-6">
      <Field
        id="patient_name"
        label="Patient name"
        field="patient_name"
        unclear={unclear}
        className="sm:col-span-4"
      >
        <WithMic
          label="Speak the patient's name"
          onValue={(v) => set("patient_name", v)}
        >
          <input
            id="patient_name"
            className={input}
            value={card.patient_name ?? ""}
            onChange={(e) => set("patient_name", e.target.value || null)}
            aria-invalid={unclear.includes("patient_name")}
          />
        </WithMic>
      </Field>
      <Field
        id="age"
        label="Age"
        field="age"
        unclear={unclear}
        className="sm:col-span-2"
      >
        <WithMic
          label="Speak the age"
          parse={(spoken) => {
            const n = toNumber(spoken);
            return n !== null && Number(n) <= 120 ? n : null;
          }}
          hint='Say the age, like "68".'
          onValue={(v) => set("age", Number(v))}
        >
          <input
            id="age"
            type="number"
            min={0}
            max={120}
            inputMode="numeric"
            className={input}
            value={card.age ?? ""}
            onChange={(e) =>
              set("age", e.target.value === "" ? null : Number(e.target.value))
            }
            aria-invalid={unclear.includes("age")}
          />
        </WithMic>
      </Field>
      <Field
        id="template"
        label="Template"
        field="template_name"
        unclear={unclear}
        className="sm:col-span-3"
      >
        <WithMic
          label="Say the template"
          parse={(spoken) =>
            matchOption(
              spoken,
              templates.map((t) => ({ value: t.id, labels: [t.name] })),
            )
          }
          hint={`Say one of: ${templates.map((t) => t.name).join(", ")}.`}
          onValue={(id) => {
            const t = templates.find((o) => o.id === id);
            onChange({
              ...card,
              template_id: t?.id ?? null,
              template_name: t?.name ?? null,
            });
          }}
        >
          <select
            id="template"
            className={input}
            value={card.template_id ?? ""}
            onChange={(e) => {
              const t = templates.find((o) => o.id === e.target.value);
              onChange({
                ...card,
                template_id: t?.id ?? null,
                template_name: t?.name ?? null,
              });
            }}
            aria-invalid={unclear.includes("template_name")}
          >
            <option value="">Choose…</option>
            {templates.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </WithMic>
      </Field>
      <Field
        id="side"
        label="Side"
        field="side"
        unclear={unclear}
        className="sm:col-span-3"
      >
        <WithMic
          label="Say the side"
          // "" (not applicable) is a real answer here, so it is passed through as "none".
          parse={(spoken) => {
            const side = matchOption(spoken, SIDES);
            return side === null ? null : side || "none";
          }}
          hint="Say right, left, both, or not applicable."
          onValue={(v) =>
            set("side", (v === "none" ? null : v) as DischargeCard["side"])
          }
        >
          <select
            id="side"
            className={input}
            value={card.side ?? ""}
            onChange={(e) =>
              set("side", (e.target.value || null) as DischargeCard["side"])
            }
          >
            <option value="">Not applicable</option>
            <option value="right">Right</option>
            <option value="left">Left</option>
            <option value="both">Both</option>
          </select>
        </WithMic>
      </Field>
      <Field
        id="language"
        label="Patient's language"
        field="language"
        unclear={unclear}
        className="sm:col-span-3"
      >
        <WithMic
          label="Say the patient's language"
          parse={(spoken) => matchOption(spoken, LANGUAGE_OPTIONS)}
          hint="Say Kannada, Hindi, Tamil or English."
          onValue={(v) => set("language", v)}
        >
          <select
            id="language"
            className={input}
            value={card.language ?? ""}
            onChange={(e) => set("language", e.target.value || null)}
            aria-invalid={unclear.includes("language")}
          >
            <option value="">Choose…</option>
            {LANG_CODES.map((code) => (
              <option key={code} value={code}>
                {LANGUAGES[code].label}
              </option>
            ))}
          </select>
        </WithMic>
      </Field>
      <Field
        id="carer_phone"
        label="Carer's phone (optional)"
        field="carer_phone"
        unclear={unclear}
        className="sm:col-span-3"
      >
        <WithMic
          label="Speak the carer's phone number"
          parse={spokenPhone}
          hint="Say the 10 digits of the mobile number."
          onValue={(v) => set("carer_phone", v)}
        >
          <input
            id="carer_phone"
            type="tel"
            inputMode="tel"
            className={input}
            value={card.carer_phone ?? ""}
            placeholder="+91 98450 12345"
            onChange={(e) => set("carer_phone", e.target.value || null)}
            aria-invalid={unclear.includes("carer_phone")}
          />
        </WithMic>
      </Field>

      <Field
        id="patient_phone"
        label="Patient's phone (optional)"
        field="patient_phone"
        unclear={unclear}
        className="sm:col-span-3"
      >
        <WithMic
          label="Speak the patient's phone number"
          parse={spokenPhone}
          hint="Say the 10 digits of the mobile number."
          onValue={(v) => set("patient_phone", v)}
        >
          <input
            id="patient_phone"
            type="tel"
            inputMode="tel"
            className={input}
            value={card.patient_phone ?? ""}
            placeholder="+91 98450 67890"
            onChange={(e) => set("patient_phone", e.target.value || null)}
            aria-invalid={unclear.includes("patient_phone")}
          />
        </WithMic>
      </Field>

      <Admission card={card} unclear={unclear} set={set} />

      <div className="mt-2 grid gap-2 border-t border-black/[0.06] pt-4 sm:col-span-6 sm:grid-cols-6">
        <p className="px-2 text-[15px] font-semibold sm:col-span-6">
          {card.source === "summary"
            ? "From the discharge summary"
            : "Clinical details (optional)"}
        </p>
        <Field
          id="diagnosis"
          label="Diagnosis and procedure"
          field="diagnosis"
          unclear={unclear}
          className="sm:col-span-6"
        >
          <input
            id="diagnosis"
            className={input}
            value={card.diagnosis ?? ""}
            onChange={(e) => set("diagnosis", e.target.value || null)}
          />
        </Field>
        <Field
          id="allergies"
          label="Allergies"
          field="allergies"
          unclear={unclear}
          hint={hints.allergies?.message}
          className="sm:col-span-3"
        >
          <input
            id="allergies"
            className={input}
            value={(card.allergies ?? []).join(", ")}
            disabled={
              card.allergies !== null &&
              card.allergies !== undefined &&
              card.allergies.length === 0 &&
              !allergyTyping
            }
            placeholder={
              card.allergies?.length === 0
                ? "No known allergies"
                : "e.g. Penicillin, sulfa drugs"
            }
            onChange={(e) => {
              const typed = e.target.value;
              setAllergyTyping(true);
              set("allergies", typed.trim() ? typed.split(/,\s*/) : null);
            }}
            aria-invalid={unclear.includes("allergies")}
          />
          <label className="flex items-center gap-2 px-0.5 text-[14px]">
            <input
              type="checkbox"
              className="size-4 accent-[oklch(0.39_0.065_163)]"
              checked={
                card.allergies !== null &&
                card.allergies !== undefined &&
                card.allergies.length === 0
              }
              onChange={(e) => {
                setAllergyTyping(false);
                set("allergies", e.target.checked ? [] : null);
              }}
            />
            No known allergies
          </label>
          {hints.allergies?.can_confirm && unclear.includes("allergies") && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="w-fit rounded-full bg-white"
              onClick={() => set("allergy_checked", true)}
            >
              <Check aria-hidden /> Checked with the doctor: safe to send
            </Button>
          )}
        </Field>
        <Field
          id="conditions"
          label="Conditions that change care (e.g. diabetes)"
          field="conditions"
          unclear={unclear}
          className="sm:col-span-3"
        >
          <input
            id="conditions"
            className={input}
            value={(card.conditions ?? []).join(", ")}
            placeholder="e.g. Type 2 diabetes, on blood thinners"
            onChange={(e) =>
              set(
                "conditions",
                e.target.value.trim() ? e.target.value.split(/,\s*/) : [],
              )
            }
          />
        </Field>
      </div>

      <div className="mt-2 flex flex-col gap-2 border-t border-black/[0.06] pt-4 sm:col-span-6">
        <p className="px-2 text-[15px] font-semibold">
          Extra instructions for this patient
        </p>
        {extras.length === 0 && (
          <p className="px-2 text-sm text-muted-foreground">
            None: the template covers it.
          </p>
        )}
        {extras.map((extra, i) => (
          <Field
            key={i}
            id={`extra-${i}`}
            label={`Instruction ${i + 1}`}
            field={`extra_instructions[${i}]`}
            unclear={unclear}
            hint={hints[`extra_instructions[${i}]`]?.message}
          >
            <div className="flex gap-2">
              <WithMic
                className="flex-1"
                label={`Speak instruction ${i + 1}`}
                onValue={(v) => setExtra(i, v)}
              >
                <input
                  id={`extra-${i}`}
                  className={input}
                  value={extra}
                  onChange={(e) => setExtra(i, e.target.value)}
                  aria-invalid={unclear.includes(`extra_instructions[${i}]`)}
                />
              </WithMic>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={`Remove instruction ${i + 1}`}
                onClick={() =>
                  set(
                    "extra_instructions",
                    extras.filter((_, j) => j !== i),
                  )
                }
              >
                <X />
              </Button>
            </div>
            {(() => {
              const h = hints[`extra_instructions[${i}]`];
              if (
                !h?.can_confirm ||
                !h.medicine_name ||
                !unclear.includes(`extra_instructions[${i}]`)
              )
                return null;
              const name = h.medicine_name;
              return (
                <div className="flex flex-wrap gap-2">
                  {h.suggestion && h.misheard && (
                    <Button
                      type="button"
                      size="sm"
                      className="rounded-full"
                      onClick={() =>
                        setExtra(
                          i,
                          extra.replace(
                            h.misheard ?? name,
                            h.suggestion ?? name,
                          ),
                        )
                      }
                    >
                      Use {h.suggestion}
                    </Button>
                  )}
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="rounded-full bg-white"
                    onClick={() =>
                      set("checked_medicines", [
                        ...(card.checked_medicines ?? []),
                        name,
                      ])
                    }
                  >
                    <Check aria-hidden /> {name} is correct
                  </Button>
                </div>
              );
            })()}
          </Field>
        ))}
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="ml-2 w-fit rounded-full"
          onClick={() => set("extra_instructions", [...extras, ""])}
        >
          <Plus /> Add instruction
        </Button>
      </div>
    </div>
  );
}

/** The admission: the patient's UHID (empty: a new one is made), the treating consultant and the
 *  ward and bed. Empty fields default to the person preparing the discharge: their own ward, and
 *  for a doctor, themselves. */
function Admission({
  card,
  unclear,
  set,
}: {
  card: DischargeCard;
  unclear: string[];
  set: <K extends keyof DischargeCard>(key: K, value: DischargeCard[K]) => void;
}) {
  const org = useQuery({
    queryKey: ["org"],
    queryFn: getOrg,
    staleTime: 300_000,
    retry: false,
  });
  const consultants = useQuery({
    queryKey: ["org", "consultants"],
    queryFn: listConsultants,
    staleTime: 300_000,
    retry: false,
  });
  const branches = org.data?.branches ?? [];
  if (!branches.length && !consultants.data?.length) return null;
  return (
    <div className="mt-2 grid gap-2 border-t border-black/[0.06] pt-4 sm:col-span-6 sm:grid-cols-6">
      <p className="px-2 text-[15px] font-semibold sm:col-span-6">Admission</p>
      <Field
        id="uhid"
        label="UHID"
        field="uhid"
        unclear={unclear}
        hint="Empty: a new number is made"
        className="sm:col-span-2"
      >
        <input
          id="uhid"
          className={cn(input, "uppercase")}
          value={card.uhid ?? ""}
          placeholder="VH00412873"
          onChange={(e) => set("uhid", e.target.value.trim() || null)}
        />
      </Field>
      <Field
        id="consultant_id"
        label="Treating consultant"
        field="consultant_id"
        unclear={unclear}
        className="sm:col-span-4"
      >
        <select
          id="consultant_id"
          className={input}
          value={card.consultant_id ?? ""}
          onChange={(e) => set("consultant_id", e.target.value || null)}
        >
          <option value="">Me, or my department&apos;s consultant</option>
          {consultants.data?.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name} · {c.designation_label}
            </option>
          ))}
        </select>
      </Field>
      <Field
        id="ward_id"
        label="Ward"
        field="ward_id"
        unclear={unclear}
        className="sm:col-span-4"
      >
        <select
          id="ward_id"
          className={input}
          value={card.ward_id ?? ""}
          onChange={(e) => set("ward_id", e.target.value || null)}
        >
          <option value="">My ward</option>
          {branches.map((b) => (
            <optgroup key={b.id} label={b.name}>
              {b.wards.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </Field>
      <Field
        id="bed"
        label="Bed"
        field="bed"
        unclear={unclear}
        className="sm:col-span-2"
      >
        <input
          id="bed"
          className={input}
          value={card.bed ?? ""}
          placeholder="3B-14"
          onChange={(e) => set("bed", e.target.value || null)}
        />
      </Field>
    </div>
  );
}
