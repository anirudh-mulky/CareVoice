import { ArrowUpRight, Check, HeartHandshake, Mic, Pause, Play, TriangleAlert } from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { cn } from "@/shared/lib/utils";
import { useReducedMotion } from "@/shared/useReducedMotion";

/*
 * "In their pocket": Sunita's real Hindi care card, built live on a phone. Four points take turns;
 * the phone shows each one happening. All Hindi lines are the doctor-approved C-section template
 * from the seed data. The phone is decorative; the points carry the meaning.
 */

const POINT_MS = 6_000;

const POINTS = [
  {
    title: "Warning signs come first",
    text: "Every card opens with what should bring the patient back today, in their language.",
  },
  {
    title: "Listen as often as needed",
    text: "Each part is read aloud. No app, no password: one private link by WhatsApp or SMS.",
  },
  {
    title: "Answer in their own words",
    text: "One big button to say how they feel. CareVoice asks again on day 1, day 3 and day 6.",
  },
  {
    title: "Family is part of it",
    text: "A husband, a son or a daughter gets the same card on their own phone, and can report too.",
  },
] as const;

const RED_FLAGS = ["बहुत ज़्यादा खून आना या बड़े थक्के", "बुखार (38°C या ज़्यादा) या कंपकंपी", "टांके लाल, सूजे हुए या मवाद निकलना"];

function useRotation(count: number, ms: number) {
  const reduced = useReducedMotion();
  const [state, setState] = useState(() => {
    const now = performance.now();
    return { index: 0, start: now, now };
  });
  useEffect(() => {
    if (reduced) return;
    const timer = window.setInterval(() => {
      setState((s) => {
        const now = performance.now();
        if (now - s.start >= ms) return { index: (s.index + 1) % count, start: now, now };
        return { ...s, now };
      });
    }, 80);
    return () => window.clearInterval(timer);
  }, [reduced, count, ms]);
  const pick = (index: number) => setState({ index, start: performance.now(), now: performance.now() });
  return { index: state.index, elapsed: reduced ? ms : state.now - state.start, pick, reduced };
}

function Wave({ playing, tone = "bg-[oklch(0.39_0.065_163)]" }: { playing: boolean; tone?: string }) {
  return (
    <span className="flex h-5 items-center gap-[3px]">
      {[6, 12, 18, 9, 15, 7, 13, 19, 8, 14, 10, 16].map((h, i) => (
        <span
          key={i}
          className={cn("w-[3px] rounded-full", tone, playing && "animate-[wave_0.9s_ease-in-out_infinite]")}
          style={{ height: h, animationDelay: `${i * 70}ms` }}
        />
      ))}
    </span>
  );
}

/** The phone screen for each point. */
function Screen({ index, elapsed }: { index: number; elapsed: number }) {
  const progress = Math.min(1, elapsed / POINT_MS);

  if (index === 0)
    return (
      <div key="flags" className="animate-rise flex flex-col gap-3">
        <div className="overflow-hidden rounded-2xl bg-white shadow-[0_1px_2px_rgb(0_0_0/0.06)]">
          <p
            className="flex items-center gap-2 bg-red-600 px-3.5 py-2.5 text-[13.5px] leading-snug font-semibold text-white"
            lang="hi"
          >
            <TriangleAlert className="size-4 shrink-0" /> इनमें से कुछ भी हो तो आज ही अस्पताल आएँ
          </p>
          <ul className="divide-y divide-black/[0.06]">
            {RED_FLAGS.map((f, i) => (
              <li
                key={f}
                lang="hi"
                className="animate-rise flex items-center gap-2.5 px-3.5 py-2.5 text-[13.5px] leading-snug"
                style={{ animationDelay: `${300 + i * 350}ms` }}
              >
                <span className="size-1.5 shrink-0 rounded-full bg-red-600" /> {f}
              </li>
            ))}
          </ul>
        </div>
        <div className="rounded-2xl bg-white/70 px-3.5 py-3 text-[12.5px] text-foreground/50" lang="hi">
          दवाइयाँ · क्या करें · क्या न करें
        </div>
      </div>
    );

  if (index === 1)
    return (
      <div key="listen" className="animate-rise flex flex-col gap-3">
        <div className="rounded-2xl bg-white p-3.5 shadow-[0_1px_2px_rgb(0_0_0/0.06)]">
          <p className="text-[11px] font-bold tracking-[0.12em] text-foreground/50 uppercase">क्या न करें</p>
          <p lang="hi" className="mt-1.5 text-[15px] leading-snug font-medium">
            छह हफ़्ते तक बच्चे से भारी कुछ न उठाएँ
          </p>
          <div className="mt-3 flex items-center gap-2.5 rounded-full bg-[oklch(0.93_0.03_150)] py-1.5 pr-3 pl-1.5">
            <span className="grid size-8 place-items-center rounded-full bg-[oklch(0.39_0.065_163)] text-white">
              <Pause className="size-3.5" />
            </span>
            <Wave playing />
            <span className="ml-auto text-[11.5px] font-semibold text-[oklch(0.39_0.065_163)] tabular-nums">
              0:0{Math.min(9, Math.floor(progress * 9))}
            </span>
          </div>
          <div className="mt-2 h-1 overflow-hidden rounded-full bg-black/[0.06]">
            <div className="h-full rounded-full bg-[oklch(0.39_0.065_163)]" style={{ width: `${progress * 100}%` }} />
          </div>
        </div>
        <div className="flex items-center gap-2.5 rounded-2xl bg-white p-3.5 opacity-70 shadow-[0_1px_2px_rgb(0_0_0/0.06)]">
          <span className="grid size-8 place-items-center rounded-full bg-black/[0.06]">
            <Play className="size-3.5" />
          </span>
          <p lang="hi" className="text-[13.5px] leading-snug">
            टांकों को साफ़ और सूखा रखें
          </p>
        </div>
      </div>
    );

  if (index === 2) {
    const heard = elapsed > 2_600;
    return (
      <div
        key="speak"
        className="animate-rise flex flex-col items-center gap-4 rounded-2xl bg-[oklch(0.24_0.04_168)] px-4 py-6 text-white"
      >
        <p lang="hi" className="text-center text-[15px] leading-snug font-medium">
          आपके टांके कैसे हैं?
        </p>
        <span className="relative grid size-20 place-items-center">
          {!heard && (
            <>
              <span className="absolute inset-0 animate-ping rounded-full bg-[oklch(0.86_0.1_80/0.35)]" />
              <span className="absolute -inset-3 animate-ping rounded-full bg-[oklch(0.86_0.1_80/0.15)] [animation-delay:300ms]" />
            </>
          )}
          <span
            className={cn(
              "relative grid size-20 place-items-center rounded-full transition-colors duration-500",
              heard ? "bg-emerald-500" : "bg-[oklch(0.86_0.1_80)] text-[oklch(0.24_0.04_168)]",
            )}
          >
            {heard ? <Check className="size-8" /> : <Mic className="size-8" />}
          </span>
        </span>
        {heard ? (
          <div className="animate-rise w-full rounded-xl bg-white/10 px-3 py-2.5 ring-1 ring-white/15">
            <p lang="hi" className="text-[13.5px] leading-snug">
              टांकों के पास बहुत खुजली हो रही है, और कुछ नहीं।
            </p>
            <p className="mt-1 text-[11.5px] text-white/70">Sent to Dr. Priya, in English</p>
          </div>
        ) : (
          <Wave playing tone="bg-[oklch(0.86_0.1_80)]" />
        )}
      </div>
    );
  }

  return (
    <div key="family" className="animate-rise flex flex-col gap-3">
      <div className="flex items-center gap-3 rounded-2xl bg-white p-3.5 shadow-[0_1px_2px_rgb(0_0_0/0.06)]">
        <span className="grid size-10 place-items-center rounded-full bg-[oklch(0.86_0.1_80)] text-[oklch(0.3_0.05_70)]">
          <HeartHandshake className="size-5" />
        </span>
        <div className="min-w-0">
          <p className="text-[14px] font-semibold">Arjun · husband</p>
          <p className="text-[12px] text-foreground/60">Same card, on his phone</p>
        </div>
      </div>
      <div className="rounded-2xl bg-white p-3.5 shadow-[0_1px_2px_rgb(0_0_0/0.06)]">
        <p className="text-[11px] font-bold tracking-[0.12em] text-foreground/50 uppercase">Day 6 · reminder</p>
        <p lang="hi" className="mt-1.5 text-[14px] leading-snug">
          कल आपके टांकों की जाँच है। कृपया अस्पताल आएँ।
        </p>
      </div>
      <div className="animate-rise rounded-2xl bg-[oklch(0.93_0.03_150)] p-3.5 [animation-delay:900ms]">
        <p className="flex items-center gap-1.5 text-[12.5px] font-semibold text-[oklch(0.39_0.065_163)]">
          <Check className="size-3.5" /> Arjun can report for Sunita too
        </p>
      </div>
    </div>
  );
}

export function LiveCareCard() {
  const { index, elapsed, pick, reduced } = useRotation(POINTS.length, POINT_MS);

  return (
    <section id="care-card" className="scroll-mt-24 py-24 sm:py-32">
      <div className="mx-auto grid w-full max-w-[1240px] items-center gap-14 px-5 sm:px-8 lg:grid-cols-2 lg:gap-20">
        {/* The phone on a warm stage */}
        <div className="relative isolate flex h-[540px] items-start justify-center overflow-hidden rounded-[32px] bg-[oklch(0.94_0.05_85)] pt-12 sm:h-[560px]">
          <div aria-hidden className="pointer-events-none absolute inset-0 -z-10">
            <div className="animate-float absolute -top-24 -left-24 size-[320px] rounded-full bg-[oklch(0.86_0.1_80)] [animation-duration:16s]" />
            <div className="animate-float absolute -right-16 bottom-24 h-[300px] w-[150px] rounded-t-full bg-[oklch(0.72_0.1_40)] [animation-delay:-5s] [animation-duration:19s]" />
            <div className="animate-float absolute -bottom-40 -left-10 size-[360px] rounded-full bg-[oklch(0.39_0.065_163)] [animation-delay:-9s] [animation-duration:22s]" />
          </div>

          <div aria-hidden className="relative w-[288px] sm:w-[310px]">
            <div className="rounded-[46px] bg-[oklch(0.2_0.02_168)] p-2.5 shadow-[0_50px_80px_-30px_rgb(40_30_10/0.55)]">
              <div className="relative flex h-[460px] flex-col overflow-hidden rounded-[38px] bg-[oklch(0.955_0.005_90)] sm:h-[480px]">
                <div className="absolute top-2.5 left-1/2 h-6 w-24 -translate-x-1/2 rounded-full bg-[oklch(0.2_0.02_168)]" />
                <div className="px-4 pt-12 pb-3">
                  <p className="text-[12px] font-semibold text-foreground/55">CareVoice · दिन 5</p>
                  <p className="mt-0.5 font-display text-[26px] leading-tight">नमस्ते, सुनीता</p>
                </div>
                <div className="flex-1 px-3">
                  <Screen index={index} elapsed={elapsed} />
                </div>
                <div className="flex items-center justify-center gap-1.5 pt-3 pb-4">
                  {POINTS.map((_, i) => (
                    <span
                      key={i}
                      className={cn(
                        "h-1.5 rounded-full transition-all duration-500",
                        i === index ? "w-5 bg-foreground" : "w-1.5 bg-foreground/20",
                      )}
                    />
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* The four points, each one a tab */}
        <div>
          <p className="text-[13px] font-semibold tracking-[0.14em] text-foreground/60 uppercase">For patients and carers</p>
          <h2 className="mt-3 font-display text-[40px] leading-[1.05] font-normal tracking-[-0.025em] sm:text-[54px]">
            The doctor's words, in their language, <span className="text-[oklch(0.39_0.065_163)] italic">in their pocket.</span>
          </h2>
          <ul className="mt-10 flex flex-col">
            {POINTS.map((p, i) => {
              const active = i === index;
              return (
                <li key={p.title} className="relative border-t border-black/[0.08]">
                  <button
                    type="button"
                    onClick={() => pick(i)}
                    aria-pressed={active}
                    className="flex w-full items-baseline gap-5 py-5 text-left"
                  >
                    <span
                      className={cn("font-mono text-[13px] transition-colors", active ? "text-foreground" : "text-foreground/40")}
                    >
                      0{i + 1}
                    </span>
                    <span className="min-w-0">
                      <span
                        className={cn(
                          "block text-[18px] font-semibold transition-colors",
                          active ? "text-foreground" : "text-foreground/55",
                        )}
                      >
                        {p.title}
                      </span>
                      <span
                        className={cn(
                          "grid text-[15.5px] leading-relaxed text-foreground/70 transition-all duration-500",
                          active ? "mt-1.5 grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0",
                        )}
                      >
                        <span className="overflow-hidden">{p.text}</span>
                      </span>
                    </span>
                  </button>
                  {active && !reduced && (
                    <span
                      aria-hidden
                      className="absolute top-[-1px] left-0 h-[2px] bg-[oklch(0.39_0.065_163)]"
                      style={{ width: `${Math.min(1, elapsed / POINT_MS) * 100}%` }}
                    />
                  )}
                </li>
              );
            })}
          </ul>
          <Link
            to="/patient"
            className="mt-6 inline-flex h-12 items-center gap-2 rounded-full bg-foreground px-6 text-[15px] font-semibold text-background transition-colors hover:bg-foreground/85"
          >
            Open a demo care card
            <ArrowUpRight className="size-4" aria-hidden />
          </Link>
        </div>
      </div>
    </section>
  );
}
