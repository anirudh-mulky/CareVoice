import { AlertTriangle, Loader2, Plus, RotateCcw, Save, Sparkles, X } from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { cn } from "@/shared/lib/utils";
import { toast } from "@/shared/toast";
import { Button } from "@/shared/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/shared/ui/card";
import { VoiceInput } from "@/shared/VoiceInput";
import { toNumber, toTime } from "@/shared/dictation";
import { WithMic } from "@/shared/FieldMic";
import type { TemplateOut } from "@/shared/api/client";
import { PageSkeleton } from "@/shared/ui/skeleton";
import { type ExtractedTemplate, extractTemplate, getTemplate, saveTemplate, type TemplateSave } from "./api";

const EXAMPLE =
  "Template for knee replacement. Paracetamol 500 mg twice daily for 5 days. Walk with support every day. " +
  "Do not kneel for 6 weeks. Come back if fever, wound pus or calf pain. If there is mild swelling, then keep " +
  "the leg raised and use an ice pack. Day 2 at 9 am remind them to do the knee exercises. Follow up on day 14.";

type Medicine = { name: string; dose: string; frequency: string; duration_days: string };
type Keywords = { keywords?: Record<string, string[]>; concepts?: string[] };
/** `original` is the English when loaded, so edits know whether the keywords still apply. */
type Flag = { id: string; label_en: string; original?: string } & Keywords;
type Minor = { id: string; symptom_en: string; remedy_en: string; original?: string } & Keywords;
type Reminder = { day: string; time: string; message_en: string };
type Draft = {
  name: string;
  condition: string;
  follow_up_day: string;
  medicines: Medicine[];
  red_flags: Flag[];
  minor_symptoms: Minor[];
  dos: string[];
  donts: string[];
  reminders: Reminder[];
};

const EMPTY: Draft = {
  name: "",
  condition: "",
  follow_up_day: "",
  medicines: [],
  red_flags: [{ id: "", label_en: "" }],
  minor_symptoms: [],
  dos: [],
  donts: [],
  reminders: [],
};

const cap = (s: string) => (s ? s[0]!.toUpperCase() + s.slice(1) : s);

function fromExtracted(t: ExtractedTemplate): Draft {
  return {
    name: cap(t.name ?? ""),
    condition: cap(t.name ?? ""),
    follow_up_day: t.follow_up_day != null ? String(t.follow_up_day) : "",
    medicines: (t.medicines ?? []).map((m) => ({
      name: m.name,
      dose: m.dose ?? "",
      frequency: m.frequency ?? "",
      duration_days: m.duration_days != null ? String(m.duration_days) : "",
    })),
    red_flags: (t.red_flags ?? []).length
      ? (t.red_flags ?? []).map((f) => ({ id: f.id, label_en: cap(f.label_en) }))
      : EMPTY.red_flags,
    minor_symptoms: (t.minor_symptoms ?? []).map((m) => ({
      id: m.id,
      symptom_en: cap(m.symptom_en),
      remedy_en: cap(m.remedy_en),
    })),
    dos: (t.dos ?? []).map(cap),
    donts: (t.donts ?? []).map(cap),
    reminders: (t.reminders ?? []).map((r) => ({ day: String(r.day), time: r.time, message_en: cap(r.message_en) })),
  };
}

/** An existing template, ready to edit (keywords kept alongside each warning sign). */
function fromTemplate(t: TemplateOut): Draft {
  return {
    name: t.name,
    condition: t.condition,
    follow_up_day: t.follow_up_day != null ? String(t.follow_up_day) : "",
    medicines: (t.medicines ?? []).map((m) => ({
      name: m.name,
      dose: m.dose ?? "",
      frequency: m.frequency ?? "",
      duration_days: m.duration_days != null ? String(m.duration_days) : "",
    })),
    red_flags: t.red_flags.map((f) => ({ ...f, original: f.label_en })),
    minor_symptoms: (t.minor_symptoms ?? []).map((m) => ({ ...m, original: m.symptom_en })),
    dos: [...(t.dos ?? [])],
    donts: [...(t.donts ?? [])],
    reminders: (t.reminders ?? []).map((r) => ({ day: String(r.day), time: r.time, message_en: r.message_en })),
  };
}

/** Keywords match what patients say to a warning sign; reworded, they may no longer fit. */
function keep(item: Keywords & { original?: string }, english: string): Keywords {
  return item.original !== undefined && item.original.trim() === english.trim()
    ? { keywords: item.keywords ?? {}, concepts: item.concepts ?? [] }
    : {};
}

function slug(text: string): string {
  return (
    text
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_|_$/g, "")
      .slice(0, 40) || "item"
  );
}

/** Stable, unique ids for warning signs and minor symptoms (kept from dictation when present). */
function withIds<T extends { id: string }>(items: T[], prefix: string, text: (item: T) => string): T[] {
  const seen = new Set<string>();
  return items.map((item) => {
    let id = item.id || `${prefix}_${slug(text(item))}`;
    let n = 2;
    while (seen.has(id)) id = `${item.id || `${prefix}_${slug(text(item))}`}_${n++}`;
    seen.add(id);
    return { ...item, id };
  });
}

/** What must be fixed before saving. Doses are never guessed, so a medicine needs one. */
function problems(d: Draft): string[] {
  const out: string[] = [];
  if (!d.name.trim()) out.push("Give the template a name.");
  if (!d.condition.trim()) out.push("Say which condition or procedure it is for.");
  if (!d.red_flags.some((f) => f.label_en.trim())) out.push("Add at least one warning sign.");
  d.medicines.forEach((m, i) => {
    if (!m.name.trim()) out.push(`Medicine ${i + 1} needs a name.`);
    else if (!m.dose.trim() || !m.frequency.trim()) out.push(`Add the dose and how often for ${m.name}.`);
  });
  d.minor_symptoms.forEach((m, i) => {
    if (m.symptom_en.trim() && !m.remedy_en.trim()) out.push(`Minor symptom ${i + 1} needs what to do.`);
  });
  d.reminders.forEach((r, i) => {
    if (!/^\d+$/.test(r.day) || !/^\d{2}:\d{2}$/.test(r.time) || !r.message_en.trim())
      out.push(`Reminder ${i + 1} needs a day, a time (HH:MM) and a message.`);
  });
  return out;
}

function toSave(d: Draft, id?: string): TemplateSave {
  return {
    ...(id ? { id } : {}),
    name: d.name.trim(),
    condition: d.condition.trim(),
    follow_up_day: d.follow_up_day ? Number(d.follow_up_day) : null,
    medicines: d.medicines.map((m) => ({
      name: m.name.trim(),
      dose: m.dose.trim(),
      frequency: m.frequency.trim(),
      duration_days: m.duration_days ? Number(m.duration_days) : null,
    })),
    red_flags: withIds(
      d.red_flags.filter((f) => f.label_en.trim()),
      "rf",
      (f) => f.label_en,
    ).map((f) => ({ id: f.id, label_en: f.label_en.trim(), ...keep(f, f.label_en) })),
    minor_symptoms: withIds(
      d.minor_symptoms.filter((m) => m.symptom_en.trim()),
      "ms",
      (m) => m.symptom_en,
    ).map((m) => ({ id: m.id, symptom_en: m.symptom_en.trim(), remedy_en: m.remedy_en.trim(), ...keep(m, m.symptom_en) })),
    dos: d.dos.map((s) => s.trim()).filter(Boolean),
    donts: d.donts.map((s) => s.trim()).filter(Boolean),
    reminders: d.reminders.map((r) => ({ day: Number(r.day), time: r.time, message_en: r.message_en.trim() })),
  };
}

const input =
  "h-11 w-full rounded-xl border border-transparent bg-[oklch(0.965_0.004_90)] px-3.5 text-[15px] outline-none placeholder:text-foreground/50 focus-visible:border-primary/40 focus-visible:bg-white focus-visible:ring-[3px] focus-visible:ring-ring/20";

function Section({
  title,
  hint,
  children,
  onAdd,
  addLabel,
  tone,
}: {
  title: string;
  hint?: string;
  children: ReactNode;
  onAdd?: () => void;
  addLabel?: string;
  tone?: "danger";
}) {
  return (
    <section className="flex flex-col gap-3 border-t border-black/[0.07] pt-5">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className={cn("flex items-center gap-2 text-[17px] font-semibold", tone === "danger" && "text-red-800")}>
            {tone === "danger" && <AlertTriangle className="size-4" aria-hidden />}
            {title}
          </h2>
          {hint && <p className="text-[14.5px] text-foreground/75">{hint}</p>}
        </div>
        {onAdd && (
          <Button type="button" variant="outline" size="sm" className="rounded-full" onClick={onAdd}>
            <Plus aria-hidden /> {addLabel}
          </Button>
        )}
      </div>
      {children}
    </section>
  );
}

function RemoveButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <Button type="button" variant="ghost" size="icon" aria-label={label} onClick={onClick} className="shrink-0 rounded-full">
      <X aria-hidden />
    </Button>
  );
}

/** A list of plain sentences (do's, don'ts). */
function Lines({ items, label, onChange }: { items: string[]; label: string; onChange: (items: string[]) => void }) {
  return (
    <div className="flex flex-col gap-2">
      {items.map((item, i) => (
        <div key={i} className="flex items-center gap-2">
          <WithMic
            className="flex-1"
            label={`Speak ${label.toLowerCase()} ${i + 1}`}
            onValue={(v) => onChange(items.map((x, j) => (j === i ? v : x)))}
          >
            <input
              aria-label={`${label} ${i + 1}`}
              className={input}
              value={item}
              onChange={(e) => onChange(items.map((x, j) => (j === i ? e.target.value : x)))}
            />
          </WithMic>
          <RemoveButton
            label={`Remove ${label.toLowerCase()} ${i + 1}`}
            onClick={() => onChange(items.filter((_, j) => j !== i))}
          />
        </div>
      ))}
    </div>
  );
}

/** Doctor dictates (or types) a standard template, checks it, and saves it as version 1. */
export function NewTemplatePage() {
  return <TemplateEditor />;
}

/** Edit an existing template: saving creates its next version. */
export function EditTemplatePage() {
  const { templateId = "" } = useParams();
  const tpl = useQuery({ queryKey: ["template", templateId, undefined], queryFn: () => getTemplate(templateId) });
  if (tpl.isPending) return <PageSkeleton label="Loading template" />;
  if (tpl.isError) return <p className="text-destructive">Template not found.</p>;
  return <TemplateEditor existing={tpl.data} />;
}

function TemplateEditor({ existing }: { existing?: TemplateOut }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<Draft | null>(existing ? fromTemplate(existing) : null);
  const [transcript, setTranscript] = useState("");
  const [busy, setBusy] = useState<"reading" | "saving" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showProblems, setShowProblems] = useState(false);

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((d) => (d ? { ...d, [key]: value } : d));

  const read = async (text: string) => {
    setBusy("reading");
    setError(null);
    try {
      const result = await extractTemplate(text);
      setTranscript(text);
      setDraft(fromExtracted(result.template));
    } catch {
      setError("Could not read that. Try again, or start from a blank template.");
    } finally {
      setBusy(null);
    }
  };

  const save = async () => {
    if (!draft) return;
    if (problems(draft).length) {
      setShowProblems(true);
      return;
    }
    setBusy("saving");
    setError(null);
    try {
      const saved = await saveTemplate(toSave(draft, existing?.id));
      await queryClient.invalidateQueries({ queryKey: ["templates"] });
      void queryClient.invalidateQueries({ queryKey: ["template", saved.id] });
      void queryClient.invalidateQueries({ queryKey: ["discharge-templates"] });
      toast(
        existing
          ? `Saved as version ${saved.version}. New discharges use it; earlier patients keep theirs.`
          : `Template "${saved.name}" saved. It is ready for discharges.`,
      );
      navigate(`/doctor/templates/${saved.id}`);
    } catch {
      setError("Could not save the template. Check the fields and try again.");
    } finally {
      setBusy(null);
    }
  };

  const issues = draft ? problems(draft) : [];

  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link
          to={existing ? `/doctor/templates/${existing.id}` : "/doctor/templates"}
          className="text-[13.5px] font-medium text-foreground/65 hover:text-foreground"
        >
          ← {existing ? existing.name : "Templates"}
        </Link>
        <h1 className="mt-1.5 font-display text-[34px] leading-[1.08] font-medium tracking-[-0.02em] sm:text-[46px]">
          {existing ? `Edit ${existing.name}` : "New template"}
        </h1>
        <p className="mt-1 max-w-2xl text-[16px] text-foreground/75">
          {existing
            ? `Version ${existing.version}. Saving creates version ${existing.version + 1}; patients already discharged keep the version they were given.`
            : "Say your standard instructions once. Every discharge for this procedure starts from them."}
        </p>
      </div>

      {!draft && (
        <Card className="py-8">
          <CardHeader className="text-center">
            <CardTitle className="text-xl">Dictate the template</CardTitle>
            <CardDescription className="mx-auto max-w-xl">
              Name it, then say the medicines with doses, what to do and not do, when to come back, what to do for minor symptoms,
              reminders and the check-up day.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col items-center gap-4">
            {busy === "reading" ? (
              <p role="status" className="flex items-center gap-2 py-12 text-lg">
                <Loader2 className="size-5 animate-spin" aria-hidden /> Reading your template…
              </p>
            ) : (
              <>
                <VoiceInput lang="en" onText={(text) => void read(text)} />
                <div className="flex flex-wrap justify-center gap-1">
                  <Button variant="link" size="sm" onClick={() => void read(EXAMPLE)}>
                    <Sparkles aria-hidden /> Use the example (knee replacement)
                  </Button>
                  <Button variant="link" size="sm" onClick={() => setDraft({ ...EMPTY })}>
                    Start from a blank template
                  </Button>
                </div>
              </>
            )}
          </CardContent>
        </Card>
      )}

      {draft && (
        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <CardTitle>{existing ? "Edit the template" : "Check the template"}</CardTitle>
                {transcript && <CardDescription className="mt-1 max-w-2xl italic">“{transcript}”</CardDescription>}
              </div>
              {existing ? (
                <Button variant="outline" size="sm" className="rounded-full" onClick={() => setDraft(fromTemplate(existing))}>
                  <RotateCcw aria-hidden /> Undo changes
                </Button>
              ) : (
                <Button
                  variant="outline"
                  size="sm"
                  className="rounded-full"
                  onClick={() => {
                    setDraft(null);
                    setShowProblems(false);
                  }}
                >
                  <RotateCcw aria-hidden /> Start again
                </Button>
              )}
            </div>
          </CardHeader>
          <CardContent className="flex flex-col gap-5">
            <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_11.5rem]">
              <label className="flex flex-col gap-1.5 text-[14px] font-medium">
                Template name
                <WithMic label="Speak the template name" onValue={(v) => set("name", v)}>
                  <input className={input} value={draft.name} onChange={(e) => set("name", e.target.value)} />
                </WithMic>
              </label>
              <label className="flex flex-col gap-1.5 text-[14px] font-medium">
                Condition or procedure
                <WithMic label="Speak the condition or procedure" onValue={(v) => set("condition", v)}>
                  <input className={input} value={draft.condition} onChange={(e) => set("condition", e.target.value)} />
                </WithMic>
              </label>
              <label className="flex flex-col gap-1.5 text-[14px] font-medium">
                Check-up day
                <WithMic
                  label="Speak the check-up day"
                  parse={toNumber}
                  hint='Say a day, like "7".'
                  onValue={(v) => set("follow_up_day", v)}
                >
                  <input
                    className={input}
                    inputMode="numeric"
                    placeholder="e.g. 7"
                    value={draft.follow_up_day}
                    onChange={(e) => set("follow_up_day", e.target.value.replace(/\D/g, ""))}
                  />
                </WithMic>
              </label>
            </div>

            <Section
              title="Warning signs"
              hint="When to come back today. Patients hear these first."
              tone="danger"
              onAdd={() => set("red_flags", [...draft.red_flags, { id: "", label_en: "" }])}
              addLabel="Add warning sign"
            >
              {draft.red_flags.map((f, i) => (
                <div key={i} className="flex items-center gap-2">
                  <WithMic
                    className="flex-1"
                    label={`Speak warning sign ${i + 1}`}
                    onValue={(v) =>
                      set(
                        "red_flags",
                        draft.red_flags.map((x, j) => (j === i ? { ...x, label_en: v } : x)),
                      )
                    }
                  >
                    <input
                      aria-label={`Warning sign ${i + 1}`}
                      className={input}
                      placeholder="e.g. Fever above 38°C"
                      value={f.label_en}
                      onChange={(e) =>
                        set(
                          "red_flags",
                          draft.red_flags.map((x, j) => (j === i ? { ...x, label_en: e.target.value } : x)),
                        )
                      }
                    />
                  </WithMic>
                  {draft.red_flags.length > 1 && (
                    <RemoveButton
                      label={`Remove warning sign ${i + 1}`}
                      onClick={() =>
                        set(
                          "red_flags",
                          draft.red_flags.filter((_, j) => j !== i),
                        )
                      }
                    />
                  )}
                </div>
              ))}
            </Section>

            <Section
              title="Medicines"
              hint="Always with the dose and how often. Nothing is guessed."
              onAdd={() => set("medicines", [...draft.medicines, { name: "", dose: "", frequency: "", duration_days: "" }])}
              addLabel="Add medicine"
            >
              {draft.medicines.map((m, i) => {
                const missing = m.name.trim() && (!m.dose.trim() || !m.frequency.trim());
                const update = (patch: Partial<Medicine>) =>
                  set(
                    "medicines",
                    draft.medicines.map((x, j) => (j === i ? { ...x, ...patch } : x)),
                  );
                return (
                  <div
                    key={i}
                    data-unclear={missing || undefined}
                    className={cn(
                      "grid items-center gap-2 rounded-xl p-2 sm:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1fr)_8.5rem_auto]",
                      missing && "bg-amber-50 ring-2 ring-amber-300",
                    )}
                  >
                    <WithMic label={`Speak medicine ${i + 1} name`} onValue={(v) => update({ name: v })}>
                      <input
                        aria-label={`Medicine ${i + 1} name`}
                        className={input}
                        placeholder="Medicine"
                        value={m.name}
                        onChange={(e) => update({ name: e.target.value })}
                      />
                    </WithMic>
                    <WithMic label={`Speak medicine ${i + 1} dose`} onValue={(v) => update({ dose: v })}>
                      <input
                        aria-label={`Medicine ${i + 1} dose`}
                        className={input}
                        placeholder="Dose"
                        value={m.dose}
                        onChange={(e) => update({ dose: e.target.value })}
                      />
                    </WithMic>
                    <WithMic label={`Speak how often to take medicine ${i + 1}`} onValue={(v) => update({ frequency: v })}>
                      <input
                        aria-label={`Medicine ${i + 1} how often`}
                        className={input}
                        placeholder="How often"
                        value={m.frequency}
                        onChange={(e) => update({ frequency: e.target.value })}
                      />
                    </WithMic>
                    <WithMic
                      label={`Speak medicine ${i + 1} days`}
                      parse={toNumber}
                      hint='Say the number of days, like "5".'
                      onValue={(v) => update({ duration_days: v })}
                    >
                      <input
                        aria-label={`Medicine ${i + 1} days`}
                        className={input}
                        inputMode="numeric"
                        placeholder="Days"
                        value={m.duration_days}
                        onChange={(e) => update({ duration_days: e.target.value.replace(/\D/g, "") })}
                      />
                    </WithMic>
                    <RemoveButton
                      label={`Remove medicine ${i + 1}`}
                      onClick={() =>
                        set(
                          "medicines",
                          draft.medicines.filter((_, j) => j !== i),
                        )
                      }
                    />
                  </div>
                );
              })}
            </Section>

            <Section
              title="Minor symptoms"
              hint="Common, harmless problems and what to do. Only these remedies are ever sent, after you approve."
              onAdd={() => set("minor_symptoms", [...draft.minor_symptoms, { id: "", symptom_en: "", remedy_en: "" }])}
              addLabel="Add minor symptom"
            >
              {draft.minor_symptoms.map((m, i) => {
                const update = (patch: Partial<Minor>) =>
                  set(
                    "minor_symptoms",
                    draft.minor_symptoms.map((x, j) => (j === i ? { ...x, ...patch } : x)),
                  );
                return (
                  <div key={i} className="grid items-center gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)_auto]">
                    <WithMic label={`Speak minor symptom ${i + 1}`} onValue={(v) => update({ symptom_en: v })}>
                      <input
                        aria-label={`Minor symptom ${i + 1}`}
                        className={input}
                        placeholder="Symptom"
                        value={m.symptom_en}
                        onChange={(e) => update({ symptom_en: e.target.value })}
                      />
                    </WithMic>
                    <WithMic label={`Speak what to do for minor symptom ${i + 1}`} onValue={(v) => update({ remedy_en: v })}>
                      <input
                        aria-label={`Minor symptom ${i + 1} remedy`}
                        className={input}
                        placeholder="What to do"
                        value={m.remedy_en}
                        onChange={(e) => update({ remedy_en: e.target.value })}
                      />
                    </WithMic>
                    <RemoveButton
                      label={`Remove minor symptom ${i + 1}`}
                      onClick={() =>
                        set(
                          "minor_symptoms",
                          draft.minor_symptoms.filter((_, j) => j !== i),
                        )
                      }
                    />
                  </div>
                );
              })}
            </Section>

            <div className="grid gap-5 lg:grid-cols-2">
              <Section title="Please do" onAdd={() => set("dos", [...draft.dos, ""])} addLabel="Add">
                <Lines items={draft.dos} label="Do" onChange={(items) => set("dos", items)} />
              </Section>
              <Section title="Please don't" onAdd={() => set("donts", [...draft.donts, ""])} addLabel="Add">
                <Lines items={draft.donts} label="Don't" onChange={(items) => set("donts", items)} />
              </Section>
            </div>

            <Section
              title="Reminders"
              hint="Sent on that day after discharge, at that time (hospital time)."
              onAdd={() => set("reminders", [...draft.reminders, { day: "", time: "09:00", message_en: "" }])}
              addLabel="Add reminder"
            >
              {draft.reminders.map((r, i) => {
                const update = (patch: Partial<Reminder>) =>
                  set(
                    "reminders",
                    draft.reminders.map((x, j) => (j === i ? { ...x, ...patch } : x)),
                  );
                return (
                  <div key={i} className="grid items-center gap-2 sm:grid-cols-[7.5rem_10rem_minmax(0,1fr)_auto]">
                    <WithMic
                      label={`Speak reminder ${i + 1} day`}
                      parse={toNumber}
                      hint='Say a day, like "3".'
                      onValue={(v) => update({ day: v })}
                    >
                      <input
                        aria-label={`Reminder ${i + 1} day`}
                        className={input}
                        inputMode="numeric"
                        placeholder="Day"
                        value={r.day}
                        onChange={(e) => update({ day: e.target.value.replace(/\D/g, "") })}
                      />
                    </WithMic>
                    <WithMic
                      label={`Speak reminder ${i + 1} time`}
                      parse={toTime}
                      hint='Say a time, like "8 pm".'
                      onValue={(v) => update({ time: v })}
                    >
                      <input
                        aria-label={`Reminder ${i + 1} time`}
                        className={input}
                        type="time"
                        value={r.time}
                        onChange={(e) => update({ time: e.target.value })}
                      />
                    </WithMic>
                    <WithMic label={`Speak reminder ${i + 1} message`} onValue={(v) => update({ message_en: v })}>
                      <input
                        aria-label={`Reminder ${i + 1} message`}
                        className={input}
                        placeholder="Message"
                        value={r.message_en}
                        onChange={(e) => update({ message_en: e.target.value })}
                      />
                    </WithMic>
                    <RemoveButton
                      label={`Remove reminder ${i + 1}`}
                      onClick={() =>
                        set(
                          "reminders",
                          draft.reminders.filter((_, j) => j !== i),
                        )
                      }
                    />
                  </div>
                );
              })}
            </Section>

            {showProblems && issues.length > 0 && (
              <div role="alert" className="rounded-xl bg-amber-50 px-4 py-3 text-[14.5px] text-amber-950 ring-1 ring-amber-300">
                <p className="font-semibold">Before saving:</p>
                <ul className="mt-1 list-disc pl-5">
                  {issues.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
              </div>
            )}

            <div className="flex flex-col items-start gap-3 border-t border-black/[0.07] pt-5 sm:flex-row sm:items-center sm:justify-between">
              <p className="max-w-2xl text-[14px] text-muted-foreground">
                {existing && existing.languages.length > 1
                  ? "Lines you leave unchanged keep their verified translations. Changed lines are shown to patients in English until translated, and the card says so."
                  : "Saved in English. Translations for patients are added by the care team before use; until then patients see English and their reports are always checked by you."}
              </p>
              <Button size="lg" className="shrink-0 rounded-full px-6" onClick={() => void save()} disabled={busy !== null}>
                {busy === "saving" ? <Loader2 className="animate-spin" aria-hidden /> : <Save aria-hidden />}
                {existing ? `Save as version ${existing.version + 1}` : "Save template"}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {error && (
        <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-red-900 ring-1 ring-red-200">
          {error}
        </p>
      )}
    </div>
  );
}
