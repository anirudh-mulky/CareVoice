import { Bell, Check, Phone, Stethoscope } from "lucide-react";
import { useState } from "react";
import { cn } from "@/shared/lib/utils";

/*
 * "A morning on the ward": a live, self-playing copy of the doctor's dashboard. Ramesh is
 * discharged and his card goes out in Kannada, Sunita reports itching and gets the doctor's own
 * remedy in Hindi, Murugan's red eye becomes an alert that jumps to the top, and the doctor calls.
 * Every name and line comes from the demo seed data. Decorative: the page describes it in text.
 */

const LOOP_MS = 24_000;
const AT = {
  rameshDraft: 1_200,
  rameshSent: 3_600,
  sunitaReport: 7_000,
  murugAlert: 10_400,
  calling: 13_600,
  remedySent: 16_400,
  rameshUnderstood: 19_400,
};

/** The three steps on the left. */
const WARD_STEPS = [
  {
    title: "Dictate",
    text: "Say the discharge in plain English at the bedside. CareVoice fills in your own template.",
    from: 0,
  },
  {
    title: "Approve",
    text: "Nothing reaches a patient until you read it and tap approve. Remedies come only from your template.",
    from: AT.rameshSent,
  },
  {
    title: "Read the replies",
    text: "Reports wait in English, alerts first, with a one-tap call back to the patient.",
    from: AT.sunitaReport,
  },
] as const;

/** The moment of the morning each step shows. Toasts stay up for the shown moment. */
const SNAPSHOT = [AT.rameshDraft + 400, AT.rameshSent + 400, AT.murugAlert + 400];

function clock(t: number): string {
  const minutes = 7 * 60 + Math.floor((t / LOOP_MS) * 150);
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${h}:${String(m).padStart(2, "0")} am`;
}

type Status = { label: string; className: string };
const STATUS = {
  draft: { label: "Draft", className: "bg-black/[0.05] text-foreground/65" },
  sent: { label: "Sent", className: "bg-sky-50 text-sky-900 ring-1 ring-sky-200" },
  alert: { label: "Alert", className: "bg-red-600 text-white" },
  understood: { label: "Understood", className: "bg-emerald-50 text-emerald-900 ring-1 ring-emerald-200" },
} satisfies Record<string, Status>;

type Row = {
  key: string;
  name: string;
  meta: string;
  lang: string;
  status: Status;
  action?: { label: string; className: string; icon?: "phone" | "check" };
  urgent?: boolean;
  fresh?: boolean;
};

function rowsAt(t: number): Row[] {
  const rows: Row[] = [];
  const alert = t >= AT.murugAlert;
  rows.push({
    key: "murugan",
    name: "Murugan, 55",
    meta: "Cataract surgery · Day 3",
    lang: "தமிழ்",
    status: alert ? STATUS.alert : STATUS.sent,
    urgent: alert,
    action: alert
      ? t >= AT.calling
        ? { label: "Calling…", className: "bg-red-600 text-white animate-pulse", icon: "phone" }
        : { label: "Open alert", className: "bg-red-600 text-white" }
      : undefined,
  });
  rows.push({
    key: "sunita",
    name: "Sunita, 29",
    meta: "C-section · Day 5",
    lang: "हिंदी",
    status: STATUS.sent,
    action:
      t >= AT.remedySent
        ? { label: "Remedy sent", className: "bg-emerald-50 text-emerald-900 ring-1 ring-emerald-200", icon: "check" }
        : t >= AT.sunitaReport
          ? { label: "1 new report", className: "bg-[oklch(0.86_0.1_80)] text-[oklch(0.3_0.05_70)]" }
          : undefined,
  });
  if (t >= AT.rameshDraft) {
    rows.push({
      key: "ramesh",
      name: "Ramesh, 68",
      meta: "Cataract surgery · Day 1",
      lang: "ಕನ್ನಡ",
      status: t >= AT.rameshUnderstood ? STATUS.understood : t >= AT.rameshSent ? STATUS.sent : STATUS.draft,
      fresh: t < AT.rameshSent + 1200,
    });
  }
  // Alerts first, as on the real dashboard.
  return rows.sort((a, b) => Number(!!b.urgent) - Number(!!a.urgent));
}

type Toast = { key: string; tone: "green" | "amber" | "red"; title: string; text: string; lang?: string };
const TOASTS: { at: number; toast: Toast }[] = [
  {
    at: AT.rameshSent,
    toast: {
      key: "sent",
      tone: "green",
      title: "Ramesh's care card sent",
      text: "ಆಪರೇಷನ್ ಆದ ಕಣ್ಣನ್ನು ಉಜ್ಜಬೇಡಿ ಅಥವಾ ಒತ್ತಬೇಡಿ",
      lang: "kn",
    },
  },
  {
    at: AT.sunitaReport,
    toast: {
      key: "minor",
      tone: "amber",
      title: "Minor · Sunita",
      text: "There is a lot of itching near the stitches, nothing else.",
    },
  },
  {
    at: AT.murugAlert,
    toast: { key: "alert", tone: "red", title: "Alert · Murugan", text: "My eye is very red and it hurts." },
  },
  {
    at: AT.remedySent,
    toast: {
      key: "remedy",
      tone: "green",
      title: "Your remedy, sent in Hindi",
      text: "टांके भरते समय खुजली आम है। जगह को साफ़ और सूखा रखें, खुजाएँ नहीं।",
      lang: "hi",
    },
  },
];
const TOAST_MS = 2_900;

const TOAST_TONE = {
  green: "bg-white [&_[data-dot]]:bg-emerald-500",
  amber: "bg-white [&_[data-dot]]:bg-amber-500",
  red: "bg-red-600 text-white [&_[data-dot]]:bg-white [&_[data-sub]]:text-white/85",
};

const ROW_H = 76;

/** The live dashboard window. */
function LiveWard({ t }: { t: number }) {
  const rows = rowsAt(t);
  const alerts = t >= AT.murugAlert ? 1 : 0;
  const reports = (t >= AT.sunitaReport ? 1 : 0) + (t >= AT.murugAlert ? 1 : 0) - (t >= AT.remedySent ? 1 : 0);
  const understood = t >= AT.rameshUnderstood ? 1 : 0;
  const toast = TOASTS.filter((x) => t >= x.at && t < x.at + TOAST_MS).at(-1)?.toast;
  const order = ["murugan", "sunita", "ramesh"];

  return (
    <div aria-hidden className="relative text-foreground">
      <div className="overflow-hidden rounded-[20px] bg-[oklch(0.975_0.004_90)] shadow-[0_60px_120px_-40px_rgb(0_0_0/0.6)] ring-1 ring-white/10">
        {/* Top bar */}
        <div className="flex items-center gap-3 border-b border-black/[0.06] bg-white px-4 py-3 sm:px-5">
          <span className="grid size-8 place-items-center rounded-lg bg-[oklch(0.24_0.04_168)] text-white">
            <Stethoscope className="size-4" />
          </span>
          <div className="min-w-0">
            <p className="truncate text-[14px] font-semibold">Dr. Priya's ward</p>
            <p className="truncate text-[12px] text-foreground/55">CareVoice Demo Hospital</p>
          </div>
          <span className="ml-auto hidden items-center gap-1.5 rounded-full whitespace-nowrap sm:inline-flex bg-[oklch(0.965_0.004_90)] px-2.5 py-1 text-[12px] font-semibold tabular-nums ring-1 ring-black/[0.05]">
            <span className="size-1.5 animate-pulse rounded-full bg-emerald-500" /> {clock(t)}
          </span>
          <span
            className={cn(
              "relative grid size-9 place-items-center rounded-full ring-1 ring-black/10",
              alerts && "animate-[wiggle_0.6s_ease-in-out_2]",
            )}
          >
            <Bell className="size-4" />
            {alerts > 0 && (
              <span className="absolute -top-1 -right-1 grid size-5 place-items-center rounded-full bg-red-600 text-[11px] font-bold text-white">
                1
              </span>
            )}
          </span>
        </div>

        <div className="p-4 sm:p-5">
          {/* Tiles */}
          <div className="grid grid-cols-3 gap-2.5">
            {[
              { label: "Alerts", value: alerts, urgent: alerts > 0 },
              { label: "Reports", value: Math.max(0, reports) },
              { label: "Understood", value: understood },
            ].map((tile) => (
              <div
                key={tile.label}
                className={cn(
                  "min-w-0 rounded-2xl px-3 py-3 transition-colors duration-500 sm:px-3.5",
                  tile.urgent ? "bg-red-600 text-white" : "bg-white shadow-[0_1px_2px_rgb(0_0_0/0.05)]",
                )}
              >
                <p
                  className={cn(
                    "truncate text-[11.5px] font-semibold sm:text-[12px]",
                    tile.urgent ? "text-white/90" : "text-foreground/60",
                  )}
                >
                  {tile.label}
                </p>
                <p key={tile.value} className="animate-rise mt-1 font-display text-[30px] leading-none tabular-nums">
                  {tile.value}
                </p>
              </div>
            ))}
          </div>

          {/* Patients: rows slide to their place, alerts first */}
          <div className="mt-4 rounded-2xl bg-white p-2 shadow-[0_1px_2px_rgb(0_0_0/0.05)]">
            <div className="relative" style={{ height: ROW_H * 3 }}>
              {order.map((key) => {
                const row = rows.find((r) => r.key === key);
                const index = rows.findIndex((r) => r.key === key);
                return (
                  <div
                    key={key}
                    className={cn(
                      "absolute inset-x-0 flex items-center gap-2.5 rounded-xl px-2 transition-all sm:gap-3 sm:px-3 duration-700 ease-[cubic-bezier(0.2,0.8,0.2,1)]",
                      row ? "opacity-100" : "translate-x-6 opacity-0",
                      row?.urgent && "bg-red-50 ring-1 ring-red-200",
                      row?.fresh && !row.urgent && "bg-[oklch(0.95_0.03_150)]",
                    )}
                    style={{ height: ROW_H - 6, top: (index < 0 ? 2 : index) * ROW_H + 3 }}
                  >
                    {row && (
                      <>
                        <span
                          className={cn(
                            "grid size-9 shrink-0 place-items-center rounded-xl font-display sm:size-10 text-[17px] transition-colors duration-500",
                            row.urgent ? "bg-red-600 text-white" : "bg-[oklch(0.93_0.03_150)] text-[oklch(0.39_0.065_163)]",
                          )}
                        >
                          {row.name.charAt(0)}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className={cn("truncate text-[14.5px] font-semibold", row.urgent && "text-red-700")}>{row.name}</p>
                          <p className="truncate text-[12.5px] text-foreground/60">
                            {row.meta} · {row.lang}
                          </p>
                        </div>
                        <span
                          className={cn(
                            "hidden shrink-0 rounded-full px-2.5 py-0.5 text-[12px] font-semibold transition-colors duration-500 sm:inline-flex",
                            row.status.className,
                          )}
                        >
                          {row.status.label}
                        </span>
                        <span className="flex shrink-0 justify-end sm:w-[118px]">
                          {row.action ? (
                            <span
                              key={row.action.label}
                              className={cn(
                                "animate-rise inline-flex h-8 items-center gap-1.5 rounded-full px-2.5 text-[12px] sm:px-3 sm:text-[12.5px] font-semibold whitespace-nowrap",
                                row.action.className,
                              )}
                            >
                              {row.action.icon === "phone" && <Phone className="size-3.5" />}
                              {row.action.icon === "check" && <Check className="size-3.5" />}
                              {row.action.label}
                            </span>
                          ) : (
                            <span
                              className={cn(
                                "inline-flex rounded-full px-2.5 py-0.5 text-[12px] font-semibold sm:hidden",
                                row.status.className,
                              )}
                            >
                              {row.status.label}
                            </span>
                          )}
                        </span>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Notification */}
      <div className="pointer-events-none absolute -bottom-20 left-1/2 sm:-bottom-8 w-[min(92%,330px)] -translate-x-1/2 sm:-right-8 sm:left-auto sm:translate-x-0 lg:-right-12">
        {toast && (
          <div
            key={toast.key}
            className={cn(
              "animate-rise rounded-2xl p-4 shadow-[0_30px_60px_-20px_rgb(0_0_0/0.55)] ring-1 ring-black/5",
              TOAST_TONE[toast.tone],
            )}
          >
            <p className="flex items-center gap-2 text-[13px] font-bold">
              <span data-dot className="size-2 rounded-full" /> {toast.title}
            </p>
            <p data-sub lang={toast.lang} className="mt-1.5 text-[14px] leading-snug text-foreground/80">
              {toast.text}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

const GRAIN = `url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='160' height='160'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='2' stitchTiles='stitch'/><feColorMatrix values='0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 0 0 0 0.18 0'/></filter><rect width='100%' height='100%' filter='url(%23n)'/></svg>")`;

/** The "For doctors" section: the three steps on the left, lit in time with the live ward on the right. */
export function LiveWardSection() {
  const [step, setStep] = useState(0);
  const t = SNAPSHOT[step] ?? 0;

  return (
    <section id="product" className="scroll-mt-24 px-2 sm:px-3">
      <div className="relative isolate overflow-hidden rounded-[32px] bg-[oklch(0.24_0.04_168)] pt-20 pb-24 text-white sm:pt-28 sm:pb-32">
        {/* Light and grain */}
        <div aria-hidden className="pointer-events-none absolute inset-0 -z-10">
          <div className="animate-float absolute -top-40 -right-32 size-[620px] rounded-full bg-[oklch(0.86_0.1_80/0.22)] blur-3xl [animation-duration:18s]" />
          <div className="animate-float absolute -bottom-48 -left-40 size-[560px] rounded-full bg-[oklch(0.6_0.1_163/0.35)] blur-3xl [animation-delay:-6s] [animation-duration:22s]" />
          <div className="absolute inset-0 bg-[linear-gradient(to_right,rgb(255_255_255/0.05)_1px,transparent_1px),linear-gradient(to_bottom,rgb(255_255_255/0.05)_1px,transparent_1px)] [background-size:64px_64px] [mask-image:radial-gradient(ellipse_70%_60%_at_70%_50%,black,transparent_80%)]" />
          <div className="animate-grain absolute -inset-[50%] opacity-60" style={{ backgroundImage: GRAIN }} />
        </div>

        <div className="mx-auto w-full max-w-[1240px] px-5 sm:px-8">
          <div className="grid items-center gap-14 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] lg:gap-16">
            <div>
              <p className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-[13px] font-semibold text-white/90 ring-1 ring-white/15">
                <span className="size-1.5 rounded-full bg-emerald-400" /> For doctors
              </p>
              <h2 className="mt-5 font-display text-[42px] leading-[1.02] font-normal tracking-[-0.025em] sm:text-[60px]">
                Your whole ward on <span className="text-[oklch(0.86_0.1_80)] italic">one screen.</span>
              </h2>
              <p className="mt-5 max-w-md text-[17px] leading-relaxed text-white/75">
                Three steps, one screen. Tap a step to see what Dr. Priya sees.
              </p>

              <ol className="mt-8 grid grid-cols-3 gap-1.5 lg:mt-10 lg:flex lg:flex-col">
                {WARD_STEPS.map((s, i) => (
                  <li key={s.title}>
                    <button
                      type="button"
                      onClick={() => setStep(i)}
                      aria-pressed={i === step}
                      className={cn(
                        "group flex h-full w-full flex-col items-start gap-2 rounded-2xl px-3 py-3 text-left transition-colors duration-300 lg:flex-row lg:items-baseline lg:gap-4 lg:px-5 lg:py-4",
                        i === step ? "bg-white/[0.1] ring-1 ring-white/20" : "hover:bg-white/[0.05]",
                      )}
                    >
                      <span
                        className={cn(
                          "grid size-7 shrink-0 place-items-center lg:translate-y-1 rounded-full font-mono text-[12px] transition-colors",
                          i === step ? "bg-[oklch(0.86_0.1_80)] text-[oklch(0.24_0.04_168)]" : "bg-white/10 text-white/70",
                        )}
                      >
                        {i + 1}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span
                          className={cn(
                            "block font-display text-[17px] leading-tight transition-colors sm:text-[20px] lg:text-[24px]",
                            i === step ? "text-white" : "text-white/60 group-hover:text-white/85",
                          )}
                        >
                          {s.title}
                        </span>
                        <span
                          className={cn(
                            "hidden text-[15px] leading-relaxed text-white/75 transition-all duration-300 lg:grid",
                            i === step ? "mt-1.5 grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0",
                          )}
                        >
                          <span className="overflow-hidden">{s.text}</span>
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ol>
              <p key={step} className="animate-rise mt-4 min-h-[3lh] px-1 text-[15.5px] leading-relaxed text-white/80 lg:hidden">
                {WARD_STEPS[step]?.text}
              </p>
              <div className="mt-4 flex items-center gap-3 px-1 lg:mt-6 lg:pl-5">
                <button
                  type="button"
                  onClick={() => setStep((x) => (x + 1) % WARD_STEPS.length)}
                  className="inline-flex h-11 items-center gap-2 rounded-full bg-[oklch(0.86_0.1_80)] px-5 text-[14.5px] font-semibold text-[oklch(0.24_0.04_168)] transition-colors hover:bg-[oklch(0.9_0.09_80)]"
                >
                  {step === WARD_STEPS.length - 1 ? "Start again" : "Next step"}
                </button>
                <span className="text-[13px] text-white/60 tabular-nums">
                  {step + 1} of {WARD_STEPS.length}
                </span>
              </div>
            </div>

            <figure className="pb-20 sm:pb-6">
              <LiveWard t={t} />
              <figcaption className="sr-only">
                A copy of the doctor's dashboard, one step at a time: Ramesh's discharge is approved and sent in Kannada, Sunita's
                minor report gets the doctor's remedy in Hindi, and Murugan's report of a red, painful eye becomes an alert at the
                top of the list, with a call to him.
              </figcaption>
            </figure>
          </div>
        </div>
      </div>
    </section>
  );
}
