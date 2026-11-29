/**
 * What each step's screen shows: the doctor's laptop or the patient's phone, filled from the
 * story being followed (see content.ts). Built from the app's own words, not screenshots, so they
 * never go stale. Decorative: the captions carry the meaning.
 */
import { AlertTriangle, Check, CheckCircle2, Clock, Mic, Send, Siren, Volume2, X } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/shared/lib/utils";
import { Waveform } from "@/shared/Waveform";
import type { Story } from "./content";

export type SceneId = "dictate" | "check" | "deliver" | "teachback" | "reminder" | "speak" | "alert" | "outcomes" | "record";

export type Device = "phone" | "laptop";

function Mic2({ listening }: { listening?: boolean }) {
  return (
    <span
      className={cn(
        "relative flex size-12 shrink-0 items-center justify-center rounded-full text-white",
        listening ? "bg-red-600" : "glow-primary bg-gradient-to-b from-[oklch(0.45_0.07_163)] to-primary",
      )}
    >
      {listening && <span className="absolute inset-0 animate-ping rounded-full bg-red-500/30 motion-reduce:hidden" />}
      <Mic className="size-5" />
    </span>
  );
}

const row = (label: string, value: string) => (
  <div className="flex justify-between gap-4 rounded-lg bg-white/80 px-3 py-2 text-[13px] ring-1 ring-black/5">
    <span className="text-muted-foreground">{label}</span>
    <span className="font-medium">{value}</span>
  </div>
);

const SCREENS: Record<SceneId, (s: Story) => ReactNode> = {
  dictate: (s) => (
    <>
      <p className="eyebrow">Speak the discharge</p>
      <div className="flex items-center gap-4">
        <Mic2 listening />
        <Waveform bars={16} className="h-8 text-primary/60" />
      </div>
      <p className="rounded-xl bg-white/80 p-3.5 text-[14px] leading-relaxed ring-1 ring-black/5">“{s.dictation}”</p>
    </>
  ),
  check: (s) => (
    <>
      <div className="grid grid-cols-2 gap-2">
        {row("Patient", s.name)}
        {row("Template", s.card.template)}
        {row("Side", s.card.side)}
        {row("Language", s.card.language)}
      </div>
      <div className="rounded-lg bg-amber-100 px-3 py-2 text-[13px] ring-2 ring-amber-400">
        <p className="font-medium">{s.card.unclear}</p>
        <p className="text-amber-900">No dose was said. Add it before sending.</p>
      </div>
      <span className="inline-flex w-fit items-center gap-2 rounded-full bg-primary/40 px-4 py-2 text-[13px] font-semibold text-white">
        <Send className="size-4" /> Approve and send
      </span>
    </>
  ),
  deliver: (s) => (
    <>
      <p className="font-display text-[26px] leading-none font-medium">{s.name}</p>
      <div className="rounded-2xl border-l-4 border-red-600 bg-red-50 p-3 ring-1 ring-red-100">
        <p className="flex items-start gap-1.5 text-[13px] font-semibold text-red-900">
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-red-600" /> {s.redFlagsTitle}
        </p>
        <ul className="mt-2 space-y-1 text-[12px] text-red-950">
          {s.redFlags.map((f) => (
            <li key={f}>• {f}</li>
          ))}
        </ul>
      </div>
      <div className="flex items-center gap-3 rounded-2xl bg-white p-3 ring-1 ring-black/5">
        <span className="flex size-9 items-center justify-center rounded-full bg-primary text-white">
          <Volume2 className="size-4" />
        </span>
        <Waveform bars={12} className="h-5 flex-1 text-primary/50" />
        <span className="text-[12px] font-medium text-primary">{s.listen}</span>
      </div>
    </>
  ),
  teachback: (s) => (
    <>
      <p className="text-[13px] font-semibold">{s.teachTitle}</p>
      <p className="rounded-2xl rounded-tl-sm bg-white p-3 text-[13px] ring-1 ring-black/5">{s.teachQuestion}</p>
      <p className="ml-auto max-w-[85%] rounded-2xl rounded-tr-sm bg-primary p-3 text-[13px] text-white">{s.teachAnswer}</p>
      <div className="rounded-2xl bg-amber-50 p-3 text-[12px] ring-1 ring-amber-200">
        <p className="font-semibold text-amber-950">{s.teachMissedLabel}</p>
        <p className="text-amber-900">{s.teachMissed}</p>
      </div>
      <div className="mt-auto flex justify-center">
        <Mic2 />
      </div>
    </>
  ),
  reminder: (s) => (
    <>
      <span className="mx-auto rounded-full bg-black/5 px-2.5 py-0.5 text-[10px] text-muted-foreground">{s.dayLabel} · 9:00</span>
      <div className="rounded-2xl rounded-tl-sm bg-white p-3 ring-1 ring-black/5">
        <p className="flex items-center gap-1.5 text-[11px] font-semibold text-primary">
          <Clock className="size-3" /> {s.reminderLabel}
        </p>
        <p className="mt-1 text-[13px] leading-relaxed">{s.reminder}</p>
        <div className="mt-2 flex items-center gap-2">
          <Volume2 className="size-3.5 text-primary" />
          <Waveform bars={10} className="h-4 text-primary/50" />
        </div>
      </div>
      <div className="mt-auto flex flex-col items-center gap-2">
        <Mic2 />
        <span className="text-[12px] text-muted-foreground">{s.micLabel}</span>
      </div>
    </>
  ),
  speak: (s) => (
    <>
      <div className="flex flex-col items-center gap-2 pt-2">
        <Mic2 listening />
        <p className="text-center text-[13px] text-muted-foreground italic">“{s.saidRomanised}”</p>
      </div>
      <div className="rounded-2xl bg-white p-3.5 ring-1 ring-black/5">
        <p className="text-[13px] leading-relaxed">{s.readBack}</p>
        <div className="mt-1.5 flex items-center gap-1.5 text-primary">
          <Volume2 className="size-3.5" />
          <Waveform bars={8} className="h-3.5 text-primary/50" />
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <span className="flex items-center justify-center gap-1.5 rounded-xl bg-primary py-3 text-[13px] font-semibold text-white">
          <Check className="size-4" /> {s.yes}
        </span>
        <span className="flex items-center justify-center gap-1.5 rounded-xl bg-white py-3 text-[13px] font-semibold ring-1 ring-black/10">
          <X className="size-4" /> {s.no}
        </span>
      </div>
    </>
  ),
  alert: (s) => (
    <>
      <p className="flex w-fit items-center gap-1.5 rounded-full bg-red-600 px-3 py-1 text-[12px] font-semibold text-white">
        <Siren className="size-3.5" /> Alert: warning sign
      </p>
      <div className="grid grid-cols-2 gap-2 text-[13px]">
        <div className="rounded-lg bg-white/80 p-3 ring-1 ring-black/5">
          <p className="eyebrow">Patient said</p>
          <p className="mt-1" lang={s.patientLang}>
            {s.saidNative}
          </p>
        </div>
        <div className="rounded-lg bg-white/80 p-3 ring-1 ring-black/5">
          <p className="eyebrow">In English</p>
          <p className="mt-1">{s.saidEnglish}</p>
        </div>
      </div>
      <ul className="space-y-1 text-[13px] text-red-900">
        {s.matchedFlags.map((f) => (
          <li key={f}>• {f}</li>
        ))}
      </ul>
      <p className="flex items-center gap-2 text-[12px] text-muted-foreground">
        <Volume2 className="size-3.5" /> Original recording · {s.medicine} · day 3
      </p>
    </>
  ),
  outcomes: (s) => (
    <>
      <div className="rounded-xl bg-red-50 p-3 ring-1 ring-red-200">
        <p className="flex items-center gap-2 text-[13px] font-semibold text-red-900">
          <Siren className="size-4" /> Warning sign or unsure → alert, “come today”
        </p>
      </div>
      <div className="rounded-xl bg-white/80 p-3 ring-1 ring-black/5">
        <p className="flex items-center gap-2 text-[13px] font-semibold">
          <CheckCircle2 className="size-4 text-emerald-600" /> Minor symptom → your template's remedy
        </p>
        <p className="mt-1.5 rounded-lg bg-emerald-50 p-2 text-[12.5px]" lang={s.patientLang}>
          {s.remedy}
        </p>
        <span className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-primary px-3 py-1 text-[12px] font-semibold text-white">
          <Send className="size-3.5" /> Approve and send
        </span>
      </div>
      <div className="rounded-xl bg-white/80 p-3 ring-1 ring-black/5">
        <p className="flex items-center gap-2 text-[13px] font-semibold">
          <Mic className="size-4 text-primary" /> Anything else → reply by voice, sent translated
        </p>
      </div>
    </>
  ),
  record: (s) => (
    <ol className="relative flex flex-col gap-2.5 border-l-2 border-primary/20 pl-4">
      {[
        ["10:02", "Discharge approved by Dr. Priya"],
        ["10:02", `Care card sent to ${s.name} and ${s.carer}`],
        ["10:15", `${s.name} played the care card`],
        ["10:18", "Teach-back passed on the second try"],
        ["Day 3 · 09:00", "Reminder sent"],
        ["Day 3 · 09:06", "Report confirmed by the patient"],
        ["Day 3 · 09:06", "Alert, and safety message sent"],
      ].map(([time, what], i) => (
        <li key={i} className="relative text-[13px]">
          <span className="absolute top-1.5 -left-[1.3rem] size-2.5 rounded-full bg-primary" />
          <span className="block text-[11px] text-muted-foreground tabular-nums">{time}</span>
          {what}
        </li>
      ))}
    </ol>
  ),
};

export function Screen({ id, story }: { id: SceneId; story: Story }) {
  return <>{SCREENS[id](story)}</>;
}
