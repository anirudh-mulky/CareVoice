import { ArrowDown, ArrowRight, Bot, Smartphone, Stethoscope } from "lucide-react";
import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { cn } from "@/shared/lib/utils";
import { COPY, type Actor, type WalkLang, WALK_LANGS } from "./content";
import { SCENE_META } from "./sceneMeta";
import { type Device, Screen } from "./Scenes";

const ACTOR_STYLE: Record<Actor, { icon: typeof Bot; className: string }> = {
  doctor: { icon: Stethoscope, className: "bg-primary/10 text-primary" },
  patient: { icon: Smartphone, className: "bg-amber-100 text-amber-900" },
  carevoice: { icon: Bot, className: "bg-black/5 text-foreground/70" },
};

const clamp = (n: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, n));
const ease = (t: number) => 1 - Math.pow(1 - clamp(t), 3);

function usePrefersReducedMotion() {
  const [reduce, setReduce] = useState(
    () => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true,
  );
  useEffect(() => {
    const mq = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    if (!mq) return;
    const on = () => setReduce(mq.matches);
    mq.addEventListener?.("change", on);
    return () => mq.removeEventListener?.("change", on);
  }, []);
  return reduce;
}

/** 0 at the top of the track, 1 when its end reaches the bottom of the screen. */
function useTrackProgress(track: React.RefObject<HTMLElement | null>) {
  const [progress, setProgress] = useState(0);
  useEffect(() => {
    let frame = 0;
    const measure = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const el = track.current;
        if (!el) return;
        const rect = el.getBoundingClientRect();
        const room = rect.height - window.innerHeight;
        setProgress(room > 0 ? clamp(-rect.top / room) : 0);
      });
    };
    measure();
    window.addEventListener("scroll", measure, { passive: true });
    window.addEventListener("resize", measure);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", measure);
      window.removeEventListener("resize", measure);
    };
  }, [track]);
  return progress;
}

/** A device frame. Its screen holds every scene of its kind, cross-fading to the current one. */
function Frame({ device, children, title }: { device: Device; children: ReactNode; title?: string }) {
  if (device === "phone") {
    return (
      <div className="glass w-[18rem] rounded-[2.6rem] p-2.5 shadow-2xl">
        <div className="relative h-[34rem] overflow-hidden rounded-[2.15rem] bg-[oklch(0.975_0.005_85)]">
          <div className="flex items-center justify-between px-5 pt-3 text-[10px] font-medium text-muted-foreground">
            <span>9:41</span>
            <span className="h-1.5 w-12 rounded-full bg-black/80" />
            <span>100%</span>
          </div>
          {children}
        </div>
      </div>
    );
  }
  return (
    <div className="w-[36rem] max-w-[92vw]">
      <div className="glass-strong overflow-hidden rounded-[1.4rem] shadow-2xl">
        <div className="flex items-center gap-1.5 border-b border-black/5 px-4 py-2.5">
          <span className="size-2.5 rounded-full bg-red-400/70" />
          <span className="size-2.5 rounded-full bg-amber-400/70" />
          <span className="size-2.5 rounded-full bg-emerald-400/70" />
          <span className="ml-3 truncate text-[12px] font-medium text-muted-foreground">{title}</span>
        </div>
        <div className="relative h-[22rem]">{children}</div>
      </div>
      <div className="mx-auto h-3 w-[110%] -translate-x-[4.5%] rounded-b-2xl bg-gradient-to-b from-black/10 to-black/5" />
    </div>
  );
}

/**
 * The walkthrough: one patient's journey, told as you scroll. A device sits on a stage: it rises
 * as you begin, leans in on what matters at each step, switches between the patient's phone and
 * the doctor's laptop, and pulls back at the end. The language switch changes the captions and
 * the patient followed (each language's demo patient, as in the seed data).
 */
export function WalkthroughPage() {
  const [params, setParams] = useSearchParams();
  const raw = params.get("lang");
  const lang: WalkLang = raw === "kn" || raw === "hi" || raw === "ta" ? raw : "en";
  const copy = COPY[lang];
  const story = copy.story;
  const steps = copy.steps;
  const N = steps.length;

  const track = useRef<HTMLDivElement>(null);
  const progress = useTrackProgress(track);
  const reduce = usePrefersReducedMotion();

  // The track is split into segments: an opening, one per step, and an ending.
  const segments = N + 2;
  const pos = Math.min(progress * segments, segments - 1e-6);
  const seg = Math.floor(pos);
  const local = pos - seg;
  const phase: "intro" | "step" | "end" = seg === 0 ? "intro" : seg > N ? "end" : "step";
  const stepIndex = phase === "intro" ? 0 : phase === "end" ? N - 1 : seg - 1;
  const step = steps[stepIndex]!;
  const meta = SCENE_META[step.scene];

  // Camera: rise and straighten at the start; lean in mid-step; pull back at the end.
  const rise = phase === "intro" ? ease(local * 1.25) : 1;
  const lean = phase === "step" ? Math.sin(Math.PI * local) : 0;
  const pull = phase === "end" ? ease(local * 1.4) : 0;
  const camera: CSSProperties = reduce
    ? {}
    : {
        transform: [
          `perspective(1400px)`,
          `translateY(${(1 - rise) * 18 + pull * -4}%)`,
          `rotateX(${(1 - rise) * 28}deg)`,
          `scale(${0.62 + 0.38 * rise + 0.16 * lean - 0.3 * pull})`,
        ].join(" "),
        transformOrigin: meta.focus,
      };
  const deviceOpacity = phase === "end" ? 1 - 0.75 * pull : 0.35 + 0.65 * rise;
  const noteShown = phase === "step" && local > 0.22 && local < 0.88;

  const goToStep = (i: number) => {
    const el = track.current;
    if (!el) return;
    const top = el.getBoundingClientRect().top + window.scrollY;
    const room = el.offsetHeight - window.innerHeight;
    window.scrollTo({ top: top + ((i + 1.5) / segments) * room, behavior: reduce ? "auto" : "smooth" });
  };

  const sceneLayer = (device: Device) =>
    steps
      .filter((s) => SCENE_META[s.scene].device === device)
      .map((s) => (
        <div
          key={s.scene}
          className={cn(
            "absolute flex flex-col gap-3 transition-opacity duration-500 motion-reduce:transition-none",
            device === "phone" ? "inset-x-0 top-7 bottom-0 px-4 pt-2 pb-5" : "inset-0 p-5",
            s.scene === step.scene ? "opacity-100" : "opacity-0",
          )}
        >
          <Screen id={s.scene} story={story} />
        </div>
      ));

  return (
    <div lang={lang} className="relative -mx-5">
      {/* Everything the walkthrough says, as plain text, for screen readers and search. */}
      <div className="sr-only">
        <h1>{copy.title}</h1>
        <p>{copy.intro}</p>
        <ol>
          {steps.map((s, i) => (
            <li key={s.scene}>
              <h2>
                {i + 1}. {s.title}
              </h2>
              <p>{s.body}</p>
            </li>
          ))}
        </ol>
      </div>

      <div ref={track} style={{ height: `${segments * 100}svh` }} className="relative">
        <div className="sticky top-0 flex h-svh flex-col px-5 pt-24 pb-6">
          {/* Controls: language and progress. */}
          <div className="mx-auto flex w-full max-w-6xl flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div
              role="group"
              aria-label={copy.languageLabel}
              className="inline-flex w-fit gap-0.5 rounded-full bg-white p-1 shadow-[0_1px_2px_rgb(0_0_0/0.06)] ring-1 ring-black/[0.05]"
            >
              {WALK_LANGS.map((l) => (
                <button
                  key={l.code}
                  type="button"
                  lang={l.code}
                  aria-pressed={l.code === lang}
                  onClick={() => setParams(l.code === "en" ? {} : { lang: l.code }, { replace: true })}
                  className={cn(
                    "rounded-full px-3.5 py-1.5 text-[14px] font-medium transition-colors",
                    l.code === lang ? "bg-primary text-primary-foreground" : "text-foreground/70 hover:bg-white/70",
                  )}
                >
                  {l.label}
                </button>
              ))}
            </div>
            <nav aria-label="Steps" className="flex w-full items-center gap-1.5 sm:max-w-md">
              {steps.map((s, i) => (
                <button
                  key={s.scene}
                  type="button"
                  onClick={() => goToStep(i)}
                  aria-label={`${copy.stepOf(i + 1, N)}: ${s.title}`}
                  aria-current={phase === "step" && stepIndex === i ? "step" : undefined}
                  className="group flex h-6 flex-1 items-center outline-none"
                >
                  <span
                    className={cn(
                      "h-1.5 w-full rounded-full transition-colors duration-300 group-focus-visible:ring-2 group-focus-visible:ring-ring/50",
                      phase !== "intro" && i <= stepIndex ? "bg-primary" : "bg-black/10 group-hover:bg-black/20",
                    )}
                  />
                </button>
              ))}
            </nav>
          </div>

          <div className="relative mx-auto grid w-full max-w-6xl flex-1 grid-rows-[minmax(0,1fr)_auto] items-center gap-4 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] lg:grid-rows-1 lg:gap-10">
            {/* Caption */}
            <div aria-hidden className="relative order-2 min-h-[11rem] lg:order-1 lg:min-h-[20rem]">
              <Fade show={phase === "intro"}>
                <p className="eyebrow">{copy.eyebrow}</p>
                <p className="mt-3 font-display text-[34px] leading-[1.05] font-medium tracking-tight text-balance sm:text-[46px]">
                  {copy.title}
                </p>
                <p className="mt-4 max-w-md text-[17px] text-pretty text-foreground/75">{copy.intro}</p>
                <p className="mt-6 inline-flex items-center gap-2 text-[14px] font-semibold text-primary">
                  <ArrowDown className="size-4 animate-bounce motion-reduce:animate-none" /> {copy.scroll}
                </p>
              </Fade>
              {steps.map((s, i) => {
                const style = ACTOR_STYLE[s.actor];
                const Icon = style.icon;
                return (
                  <Fade key={s.scene} show={phase === "step" && stepIndex === i}>
                    <div className="flex items-center gap-3">
                      <span className="font-display text-[44px] leading-none font-medium text-primary/45 tabular-nums">
                        {String(i + 1).padStart(2, "0")}
                      </span>
                      <span
                        className={cn(
                          "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[12.5px] font-medium",
                          style.className,
                        )}
                      >
                        <Icon className="size-3.5" /> {copy.actors[s.actor]}
                      </span>
                    </div>
                    <p className="mt-3 font-display text-[28px] leading-tight font-medium tracking-tight sm:text-[34px]">
                      {s.title}
                    </p>
                    <p className="mt-3 max-w-md text-[16px] leading-relaxed text-pretty text-foreground/75 sm:text-[17px]">
                      {s.body}
                    </p>
                  </Fade>
                );
              })}
              <Fade show={phase === "end"}>
                <p className="font-display text-[36px] leading-tight font-medium tracking-tight sm:text-[44px]">
                  {copy.endTitle}
                </p>
                <p className="mt-3 max-w-md text-[17px] text-foreground/75">{copy.endBody}</p>
              </Fade>
            </div>

            {/* Stage */}
            <div className="relative order-1 flex h-full min-h-0 items-center justify-center lg:order-2">
              <div
                aria-hidden
                className="absolute inset-[12%] rounded-full bg-[radial-gradient(circle,oklch(0.75_0.1_165/0.35),transparent_70%)] blur-3xl"
              />
              <div
                aria-hidden
                style={{ ...camera, opacity: deviceOpacity }}
                className="relative origin-center scale-[0.62] will-change-transform sm:scale-[0.8] lg:scale-100"
              >
                {(["phone", "laptop"] as Device[]).map((device) => (
                  <div
                    key={device}
                    className={cn(
                      "transition-[opacity,transform] duration-500 ease-out motion-reduce:transition-none",
                      device === meta.device
                        ? "relative opacity-100"
                        : "pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 scale-90 opacity-0",
                    )}
                  >
                    <Frame device={device} title={device === "laptop" ? meta.window?.(story) : undefined}>
                      {sceneLayer(device)}
                    </Frame>
                  </div>
                ))}
                {steps.map((s) => {
                  const note = SCENE_META[s.scene].note;
                  if (!note) return null;
                  const shown = noteShown && s.scene === step.scene;
                  return (
                    <div
                      key={s.scene}
                      className={cn(
                        "glass absolute hidden rounded-2xl px-3.5 py-2.5 text-[13px] leading-snug shadow-lg transition-all duration-500 motion-reduce:transition-none sm:block",
                        note.place,
                        note.tone === "red" && "bg-red-50/95 text-red-950",
                        note.tone === "green" && "bg-emerald-50/95 text-emerald-950",
                        shown ? "translate-y-0 opacity-100" : "translate-y-3 opacity-0",
                      )}
                    >
                      {note.text(copy)}
                    </div>
                  );
                })}
              </div>

              {/* The ending: an invitation to try it. */}
              <div
                className={cn(
                  "absolute inset-0 flex items-center justify-center transition-all duration-500 motion-reduce:transition-none",
                  phase === "end" ? "opacity-100" : "pointer-events-none translate-y-6 opacity-0",
                )}
              >
                <div className="flex flex-col items-center gap-4 rounded-[2rem] bg-white px-8 py-9 text-center shadow-[0_20px_50px_-20px_rgb(41_37_30/0.35)]">
                  <p className="font-display text-[28px] font-medium tracking-tight">{copy.endTitle}</p>
                  <div className="flex flex-wrap justify-center gap-3">
                    <Link
                      to="/login?role=doctor"
                      tabIndex={phase === "end" ? undefined : -1}
                      className="glow-primary inline-flex items-center gap-2 rounded-full bg-gradient-to-b from-[oklch(0.45_0.07_163)] to-primary px-6 py-3 font-semibold text-primary-foreground transition hover:brightness-110"
                    >
                      {copy.tryDoctor} <ArrowRight className="size-4" aria-hidden />
                    </Link>
                    <Link
                      to="/login?role=patient"
                      tabIndex={phase === "end" ? undefined : -1}
                      className="inline-flex items-center gap-2 rounded-full bg-white px-6 py-3 font-semibold ring-1 ring-black/10 transition hover:bg-white/80"
                    >
                      {copy.tryPatient} <ArrowRight className="size-4" aria-hidden />
                    </Link>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Caption layers sit on top of each other and cross-fade. */
function Fade({ show, children }: { show: boolean; children: ReactNode }) {
  return (
    <div
      className={cn(
        "absolute inset-x-0 top-1/2 -translate-y-1/2 transition-all duration-500 ease-out motion-reduce:transition-none",
        show ? "opacity-100" : "pointer-events-none translate-y-[calc(-50%+12px)] opacity-0",
      )}
    >
      {children}
    </div>
  );
}
