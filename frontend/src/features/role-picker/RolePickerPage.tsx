import { ArrowRight, Check, MessageCircle, Phone as PhoneIcon, Play, Plus } from "lucide-react";
import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useAuthOptions } from "@/shared/auth";
import { cn } from "@/shared/lib/utils";
import { CheckupArt, EyeDropsArt, PhoneRemedyArt } from "./Illustrations";
import { LiveCareCard } from "./LiveCareCard";
import { LiveWardSection } from "./LiveWard";
import { ModeBadge } from "@/shared/ModeBadge";
import { Toaster } from "@/shared/Toaster";
import { useReducedMotion } from "@/shared/useReducedMotion";

/*
 * The product page at "/". Its layout follows the pattern of modern health product sites: a
 * slim announcement bar, a large navbar that turns into a floating pill on scroll, a full-bleed
 * hero with one real product shot, and real screens and real patient words below. Every screen
 * shown is a capture of this app, and every quote comes from the demo seed data.
 */

const DARK = "bg-[oklch(0.24_0.04_168)]";

/* ---- Scroll helpers ------------------------------------------------------------------------ */

/** Shows each `[data-reveal]` element as it scrolls into view. Without an observer, shows all. */
function useReveal() {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const items = root.current?.querySelectorAll<HTMLElement>("[data-reveal]") ?? [];
    if (typeof IntersectionObserver === "undefined") {
      items.forEach((el) => el.setAttribute("data-shown", ""));
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.setAttribute("data-shown", "");
            observer.unobserve(entry.target);
          }
        }
      },
      { rootMargin: "0px 0px -8% 0px", threshold: 0.12 },
    );
    items.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, []);
  return root;
}

const delay = (ms: number) => ({ "--reveal-delay": `${ms}ms` }) as CSSProperties;

function useScrolled(offset = 24) {
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > offset);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [offset]);
  return scrolled;
}

/* ---- Page ---------------------------------------------------------------------------------- */

export function RolePickerPage({ actions }: { actions?: ReactNode }) {
  const root = useReveal();
  return (
    <div ref={root} className="min-h-svh bg-background text-foreground">
      <AnnouncementBar actions={actions} />
      <SiteHeader />
      <main>
        <Hero />
        <Ticker />
        <Patients />
        <LiveWardSection />
        <LiveCareCard />
        <Safety />
        <Faq />
        <FinalCta />
      </main>
      <SiteFooter />
      <Toaster />
    </div>
  );
}

/** True only when this server runs the open demo (demo sign-in on). A real deploy says so before
 *  anything promises "no account": until the server answers, the page uses the real-deploy wording. */
function useDemoOpen() {
  return useAuthOptions().data?.demo_login === true;
}

function Container({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("mx-auto w-full max-w-[1240px] px-5 sm:px-8", className)}>{children}</div>;
}

/* ---- Announcement bar + navbar --------------------------------------------------------------- */

function AnnouncementBar({ actions }: { actions?: ReactNode }) {
  const demo = useDemoOpen();
  return (
    <div className={cn(DARK, "text-white")}>
      <Container className="flex h-12 items-center justify-between gap-4">
        <Link
          to="/login?role=doctor"
          className="group inline-flex min-w-0 items-center gap-2 text-[13px] text-white/85 hover:text-white"
        >
          <span className="truncate">
            {demo
              ? "The demo ward is open. No account, no keys, two minutes end to end."
              : "Staff sign in with their hospital account. Patients just open the link their doctor sends."}
          </span>
          <ArrowRight className="size-3.5 shrink-0 transition-transform group-hover:translate-x-0.5" aria-hidden />
        </Link>
        {actions && <div className="flex shrink-0 items-center gap-2 text-foreground">{actions}</div>}
      </Container>
    </div>
  );
}

const NAV = [
  { href: "#patients", label: "Patients" },
  { href: "#product", label: "For doctors" },
  { href: "#care-card", label: "Care card" },
  { href: "#safety", label: "Safety" },
  { href: "#faq", label: "FAQ" },
];

function Wordmark({ light = false }: { light?: boolean }) {
  return (
    <Link to="/" className="flex items-center gap-3" aria-label="CareVoice home">
      <img src="/favicon.svg" alt="" className="size-9 shrink-0" />
      <span
        className={cn(
          "font-display text-[26px] leading-none font-medium tracking-[-0.02em] transition-colors",
          light && "text-white",
        )}
      >
        CareVoice
      </span>
    </Link>
  );
}

function SiteHeader() {
  const scrolled = useScrolled();
  const demo = useDemoOpen();
  return (
    <header className="sticky top-0 z-40 h-[84px] px-2 sm:px-3">
      <div
        className={cn(
          "mx-auto transition-all duration-500 ease-[cubic-bezier(0.2,0.7,0.2,1)]",
          scrolled
            ? "mt-3 max-w-[1120px] rounded-full bg-[oklch(0.24_0.04_168/0.88)] px-2 text-white shadow-[0_20px_50px_-20px_rgb(0_0_0/0.5)] ring-1 ring-white/10 backdrop-blur-xl"
            : "mt-0 max-w-[1240px] px-3 sm:px-5",
        )}
      >
        <div
          className={cn(
            "flex items-center justify-between gap-6 transition-all duration-500 xl:grid xl:grid-cols-[1fr_auto_1fr]",
            scrolled ? "h-[60px] pl-3" : "h-[84px]",
          )}
        >
          <nav aria-label="Sections" className="hidden items-center gap-0.5 xl:flex">
            {NAV.map((item) => (
              <a
                key={item.href}
                href={item.href}
                className={cn(
                  "rounded-full px-3.5 py-2 text-[15px] font-medium whitespace-nowrap transition-colors",
                  scrolled
                    ? "text-white/80 hover:bg-white/10 hover:text-white"
                    : "text-foreground/75 hover:bg-black/5 hover:text-foreground",
                )}
              >
                {item.label}
              </a>
            ))}
          </nav>
          <div className="lg:justify-self-center">
            <Wordmark light={scrolled} />
          </div>
          <div className="flex items-center justify-end gap-1.5">
            <Link
              to={demo ? "/login" : "/how-it-works"}
              className={cn(
                "hidden rounded-full px-4 py-2.5 text-[15px] font-medium transition-colors sm:block",
                scrolled ? "text-white/85 hover:text-white" : "text-foreground/80 hover:text-foreground",
              )}
            >
              {demo ? "Sign in" : "How it works"}
            </Link>
            <Link
              to="/login?role=doctor"
              className={cn(
                "inline-flex h-11 items-center gap-2 rounded-full px-5 text-[15px] font-semibold whitespace-nowrap transition-colors",
                scrolled ? "bg-white text-foreground hover:bg-white/90" : "bg-foreground text-background hover:bg-foreground/85",
              )}
            >
              <span className="hidden sm:inline">{demo ? "Open the demo ward" : "Staff sign in"}</span>
              <span className="sm:hidden">{demo ? "Try the demo" : "Sign in"}</span>
            </Link>
          </div>
        </div>
      </div>
    </header>
  );
}

/* ---- Hero ---------------------------------------------------------------------------------- */

/*
 * The hero window plays the product's main features one after another: the doctor dictates a
 * discharge, a patient's words become an alert, and a minor symptom gets the doctor's own remedy.
 * Every line comes from the demo seed data.
 */
type Scene = {
  tab: string;
  window: string;
  who: string;
  chips: string[];
  saidLabel: string;
  said: string;
  saidLang: string;
  english?: string;
  lines: { label: string; text: string; tone?: "red" | "amber" | "green"; lang?: string }[];
  idle: string;
  done: ReactNode;
  doneClass: string;
  doneNote: string;
  overlay: ReactNode;
};

const SCENES: Scene[] = [
  {
    tab: "Dictate",
    window: "New discharge",
    who: "Ramesh, 68",
    chips: ["Today", "Cataract surgery", "ಕನ್ನಡ"],
    saidLabel: "Dr. Priya said",
    said: "Ramesh, 68, cataract surgery on the left eye. Moxifloxacin eye drops, one drop four times a day for a week. Don't rub the eye. Check-up on day six.",
    saidLang: "en",
    lines: [
      { label: "Medicine", text: "Moxifloxacin 0.5% eye drops · 1 drop · 4 times a day · 7 days" },
      { label: "Don't", text: "Do not rub or press the operated eye" },
      { label: "Check-up", text: "Day 6 · eye check-up at the hospital" },
    ],
    idle: "Approve and send",
    done: (
      <>
        <Check className="size-4" /> Approved
      </>
    ),
    doneClass: "bg-[oklch(0.93_0.03_150)] text-primary",
    doneNote: "Sent by WhatsApp",
    overlay: (
      <PhoneCard title="Ramesh's care card">
        <p lang="kn" className="text-[14px] leading-snug font-medium">
          ಆಪರೇಷನ್ ಆದ ಕಣ್ಣನ್ನು ಉಜ್ಜಬೇಡಿ ಅಥವಾ ಒತ್ತಬೇಡಿ
        </p>
        <VoicePill />
      </PhoneCard>
    ),
  },
  {
    tab: "Alert",
    window: "Patient report",
    who: "Murugan, 55",
    chips: ["Day 3", "Cataract surgery", "தமிழ்"],
    saidLabel: "Murugan said",
    said: "கண் ரொம்ப சிவப்பா இருக்கு, வலிக்குது.",
    saidLang: "ta",
    english: "My eye is very red and it hurts.",
    lines: [
      { label: "Red flag", text: "Increasing redness of the eye", tone: "red" },
      { label: "Red flag", text: "Increasing eye pain that painkillers do not relieve", tone: "red" },
    ],
    idle: "Checking warning signs",
    done: (
      <>
        <span className="size-2 rounded-full bg-white" /> Alert
      </>
    ),
    doneClass: "bg-red-600 text-white",
    doneNote: "Top of Dr. Priya's list",
    overlay: (
      <PhoneCard title="Dr. Priya · now" tone="red">
        <p className="text-[14px] leading-snug font-semibold text-red-700">New alert · Murugan</p>
        <p className="mt-1 text-[12.5px] leading-snug text-foreground/75">My eye is very red and it hurts.</p>
        <span className="mt-3 flex items-center justify-center gap-1.5 rounded-full bg-red-600 py-2 text-[12.5px] font-semibold text-white">
          <PhoneIcon className="size-3.5" /> Call Murugan
        </span>
      </PhoneCard>
    ),
  },
  {
    tab: "Remedy",
    window: "Patient report",
    who: "Sunita, 29",
    chips: ["Day 5", "C-section", "हिंदी"],
    saidLabel: "Sunita said",
    said: "टांकों के पास बहुत खुजली हो रही है, और कुछ नहीं।",
    saidLang: "hi",
    english: "There is a lot of itching near the stitches, nothing else.",
    lines: [
      { label: "Minor", text: "Mild itching around the wound", tone: "amber" },
      {
        label: "Your remedy",
        text: "Itching is common as the wound heals. Keep it clean and dry and do not scratch.",
        tone: "green",
      },
    ],
    idle: "Send your remedy",
    done: (
      <>
        <Check className="size-4" /> Sent
      </>
    ),
    doneClass: "bg-[oklch(0.93_0.03_150)] text-primary",
    doneNote: "In Hindi, after your approval",
    overlay: (
      <PhoneCard title="Sunita's messages">
        <p lang="hi" className="text-[13.5px] leading-snug font-medium">
          टांके भरते समय खुजली आम है। जगह को साफ़ और सूखा रखें, खुजाएँ नहीं।
        </p>
        <VoicePill />
      </PhoneCard>
    ),
  },
];

const TYPE_MS = 26;
const NATIVE_MS = 55;
const ENGLISH_MS = 900;
const LINE_MS = 650;
const DONE_MS = 900;
const HOLD_MS = 3600;

function sceneTiming(scene: Scene) {
  const typing = scene.said.length * (scene.saidLang === "en" ? TYPE_MS : NATIVE_MS);
  const english = scene.english ? ENGLISH_MS : 0;
  const lines = scene.lines.length * LINE_MS;
  return { typing, english, lines, total: typing + english + lines + DONE_MS + HOLD_MS };
}
type Step = { index: number; scene: Scene } & ReturnType<typeof sceneTiming>;
const PLAN: Step[] = SCENES.map((scene, index) => ({ index, scene, ...sceneTiming(scene) }));
const FIRST = PLAN[0] as Step;
const CYCLE = PLAN.reduce((sum, x) => sum + x.total, 0);

/** Where the hero demo is: which scene, and how far into it. Frozen on the first scene's end when motion is reduced. */
function useDemoClock(): { step: Step; local: number } {
  const reduced = useReducedMotion();
  const [t, setT] = useState(0);
  useEffect(() => {
    if (reduced) return;
    const start = performance.now();
    const timer = window.setInterval(() => setT((performance.now() - start) % CYCLE), 40);
    return () => window.clearInterval(timer);
  }, [reduced]);
  if (reduced) return { step: FIRST, local: FIRST.total - 1 };
  let rest = t;
  for (const step of PLAN) {
    if (rest < step.total) return { step, local: rest };
    rest -= step.total;
  }
  return { step: FIRST, local: 0 };
}

function PhoneCard({ title, tone, children }: { title: string; tone?: "red"; children: ReactNode }) {
  return (
    <div className="w-[196px] rounded-[30px] bg-[oklch(0.18_0.02_165)] p-2 shadow-[0_30px_60px_-20px_rgb(0_0_0/0.55)]">
      <div className={cn("rounded-[23px] px-3.5 pt-4 pb-4", tone === "red" ? "bg-red-50" : "bg-[oklch(0.975_0.005_85)]")}>
        <p className="mb-2 text-[10.5px] font-semibold tracking-[0.08em] text-foreground/55 uppercase">{title}</p>
        {children}
      </div>
    </div>
  );
}

function VoicePill() {
  return (
    <div className="mt-3 flex items-center gap-2 rounded-full bg-primary py-1.5 pr-3 pl-1.5 text-white">
      <span className="grid size-7 place-items-center rounded-full bg-white/20">
        <Play className="size-3.5 fill-current" />
      </span>
      <span className="flex h-4 flex-1 items-center gap-[3px]">
        {[5, 9, 14, 8, 12, 6, 10, 15, 7, 11, 5, 9].map((h, i) => (
          <span
            key={i}
            style={{ height: h, animationDelay: `${i * 90}ms` }}
            className="w-[2.5px] animate-pulse rounded-full bg-white/85"
          />
        ))}
      </span>
    </div>
  );
}

const LINE_TONES = {
  red: "bg-red-50 text-red-900 [&>span:first-child]:text-red-700",
  amber: "bg-amber-50 text-amber-950 [&>span:first-child]:text-amber-700",
  green: "bg-[oklch(0.95_0.025_150)] [&>span:first-child]:text-primary",
};

/** The product window, rotating through the main features. */
function HeroDemo() {
  const { step: time, local } = useDemoClock();
  const { scene, index } = time;
  const charMs = scene.saidLang === "en" ? TYPE_MS : NATIVE_MS;
  const typed = Math.min(scene.said.length, Math.floor(local / charMs));
  const typingDone = typed >= scene.said.length;
  const showEnglish = !!scene.english && local > time.typing + 150;
  const afterEnglish = local - time.typing - time.english;
  const lines = afterEnglish >= 0 ? Math.min(scene.lines.length, Math.floor(afterEnglish / LINE_MS) + 1) : 0;
  const done = afterEnglish > time.lines + DONE_MS * 0.6;

  return (
    <div aria-hidden className="relative">
      {/* Which feature is playing */}
      <div className="mb-4 flex items-center gap-2">
        {SCENES.map((s, i) => (
          <span
            key={s.tab}
            className={cn(
              "relative overflow-hidden rounded-full px-4 py-1.5 text-[13px] font-semibold transition-colors duration-300",
              i === index ? "bg-white text-foreground shadow-sm ring-1 ring-black/[0.06]" : "bg-white/50 text-foreground/55",
            )}
          >
            {s.tab}
            <span
              className="absolute bottom-0 left-0 h-[2px] bg-primary"
              style={{ width: i === index ? `${(local / time.total) * 100}%` : "0%" }}
            />
          </span>
        ))}
      </div>

      <div
        key={index}
        className="animate-rise rounded-[18px] bg-white shadow-[0_40px_90px_-40px_rgb(41_37_30/0.45),0_0_0_1px_rgb(0_0_0/0.06)]"
      >
        <div className="flex items-center gap-1.5 border-b border-black/[0.06] px-4 py-3">
          <span className="size-3 rounded-full bg-[#ff5f57]" />
          <span className="size-3 rounded-full bg-[#febc2e]" />
          <span className="size-3 rounded-full bg-[#28c840]" />
          <span className="ml-3 text-[12.5px] font-medium text-foreground/50">CareVoice · {scene.window}</span>
        </div>
        <div className="flex h-[490px] flex-col overflow-hidden px-6 pt-6 pb-6 sm:px-8">
          <p className="font-display text-[28px] leading-tight tracking-[-0.01em]">{scene.who}</p>
          <div className="mt-3 flex flex-wrap gap-1.5 text-[12.5px] font-medium text-foreground/70">
            {scene.chips.map((c) => (
              <span key={c} className="rounded-full bg-[oklch(0.965_0.004_90)] px-2.5 py-1 ring-1 ring-black/[0.05]">
                {c}
              </span>
            ))}
          </div>

          <p className="mt-6 flex items-center gap-2 text-[12px] font-semibold tracking-[0.1em] text-foreground/50 uppercase">
            <span className={cn("size-2 rounded-full", typingDone ? "bg-foreground/25" : "animate-pulse bg-red-500")} />
            {typingDone ? scene.saidLabel : "Listening"}
          </p>
          <p
            lang={scene.saidLang}
            className={cn(
              "mt-2 leading-relaxed text-foreground/80",
              scene.saidLang === "en" ? "min-h-[96px] text-[16px]" : "min-h-[36px] text-[19px] font-medium",
            )}
          >
            {scene.said.slice(0, typed)}
            {!typingDone && <span className="ml-0.5 inline-block h-[1.1em] w-[2px] translate-y-[3px] animate-pulse bg-primary" />}
          </p>
          {scene.english && (
            <p
              className={cn(
                "mt-3 font-display text-[19px] leading-snug transition-all duration-500",
                showEnglish ? "translate-y-0 opacity-100" : "translate-y-1 opacity-0",
              )}
            >
              <span className="mr-2 align-middle font-sans text-[11px] font-semibold tracking-[0.1em] text-foreground/45 uppercase">
                In English
              </span>
              “{scene.english}”
            </p>
          )}

          <ul className="mt-4 flex flex-col gap-2">
            {scene.lines.map((l, i) => (
              <li
                key={`${l.label}-${i}`}
                className={cn(
                  "flex items-baseline gap-3 rounded-xl px-3.5 py-2.5 text-[14px] transition-all duration-500",
                  l.tone ? LINE_TONES[l.tone] : "bg-[oklch(0.975_0.006_150)] [&>span:first-child]:text-primary",
                  i < lines ? "translate-y-0 opacity-100" : "translate-y-2 opacity-0",
                )}
              >
                <span className="w-[84px] shrink-0 text-[12px] font-semibold">{l.label}</span>
                <span className="text-foreground/85">{l.text}</span>
              </li>
            ))}
          </ul>

          <div className="mt-auto flex items-center gap-3 pt-6">
            <span
              className={cn(
                "inline-flex h-10 items-center gap-2 rounded-full px-5 text-[14px] font-semibold transition-colors duration-500",
                done ? scene.doneClass : "bg-primary text-primary-foreground",
              )}
            >
              {done ? scene.done : scene.idle}
            </span>
            <span className="text-[13px] text-foreground/55 sm:mr-[150px] xl:mr-[120px]">
              {done ? scene.doneNote : "Checked by you"}
            </span>
          </div>
        </div>
      </div>

      {/* The other end: the patient's phone, or the doctor's */}
      <div
        className={cn(
          "absolute -right-4 -bottom-16 transition-all duration-700 xl:-right-10",
          done ? "translate-y-0 opacity-100" : "translate-y-4 opacity-0",
        )}
      >
        {scene.overlay}
      </div>
    </div>
  );
}

const GRAIN = `url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='160' height='160'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='2' stitchTiles='stitch'/><feColorMatrix values='0 0 0 0 0.3 0 0 0 0 0.28 0 0 0 0 0.24 0 0 0 0.35 0'/></filter><rect width='100%' height='100%' filter='url(%23n)'/></svg>")`;

/** The brand shapes behind the hero: sage wash, a deep green circle, a gold sun and a clay arch, drifting slowly. */
function HeroBackground() {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-x-0 -top-[84px] bottom-0 -z-10 overflow-hidden">
      <div className="absolute inset-0 bg-[linear-gradient(180deg,oklch(0.95_0.03_150)_0%,oklch(0.965_0.018_120)_55%,var(--background)_100%)]" />
      {/* Soft botanical photo, faded out towards the bottom */}
      <img
        src="/images/hero-botanical.webp"
        alt=""
        className="absolute inset-0 size-full object-cover opacity-60 mix-blend-multiply [mask-image:linear-gradient(to_bottom,black_45%,transparent_95%)]"
      />
      {/* Gold sun, top right */}
      <div className="animate-float absolute -top-[180px] -right-[140px] size-[560px] rounded-full bg-[oklch(0.86_0.1_80)] [animation-duration:16s] sm:-top-[120px] sm:-right-[60px] lg:size-[620px]" />
      {/* Clay arch, rising from the bottom right */}
      <div className="animate-float absolute -right-[40px] -bottom-[120px] hidden h-[520px] w-[260px] rounded-t-full bg-[oklch(0.72_0.1_40)] [animation-delay:-5s] [animation-duration:20s] sm:block" />
      {/* Deep green circle, bottom, behind the product */}
      <div className="animate-float absolute -bottom-[380px] left-[36%] hidden size-[680px] rounded-full bg-[oklch(0.39_0.065_163)] [animation-delay:-9s] [animation-duration:22s] lg:block" />
      {/* Small white moon */}
      <div className="animate-float absolute top-[34%] right-[44%] hidden size-[110px] rounded-full bg-white/80 [animation-delay:-3s] [animation-duration:14s] lg:block" />
      {/* Keep the text side calm and readable */}
      <div className="absolute inset-y-0 left-0 w-full bg-[linear-gradient(90deg,oklch(0.97_0.015_140/0.55)_0%,oklch(0.97_0.015_140/0.45)_34%,transparent_52%)] max-lg:bg-[linear-gradient(180deg,oklch(0.97_0.015_140/0.7),oklch(0.97_0.015_140/0.92))]" />
      <div className="absolute inset-0 opacity-[0.22] mix-blend-multiply" style={{ backgroundImage: GRAIN }} />
    </div>
  );
}

function Hero() {
  return (
    <section className="relative isolate">
      <HeroBackground />
      <Container className="grid items-center gap-14 pt-10 pb-20 sm:pt-14 lg:min-h-[calc(100svh-150px)] lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] lg:gap-16 lg:pt-6 lg:pb-24">
        <div>
          <a
            href="#patients"
            style={{ animationDelay: "0ms" }}
            className="animate-rise inline-flex items-center gap-2 rounded-full bg-white py-1 pr-3 pl-1 text-[13.5px] font-medium text-foreground/80 shadow-sm ring-1 ring-black/[0.06] transition-colors hover:text-foreground"
          >
            <span className="rounded-full bg-[oklch(0.93_0.03_150)] px-2 py-0.5 text-[12px] font-semibold text-primary">New</span>
            Kannada, Hindi and Tamil, read aloud
            <ArrowRight className="size-3.5" aria-hidden />
          </a>

          <h1
            style={{ animationDelay: "80ms" }}
            className="animate-rise mt-7 font-display text-[52px] leading-[1.02] font-normal tracking-[-0.03em] sm:text-[68px] xl:text-[84px]"
          >
            The doctor speaks once. <span className="text-primary">The patient understands.</span>
          </h1>

          <p
            style={{ animationDelay: "160ms" }}
            className="animate-rise mt-7 text-[19px] leading-[1.5] font-medium text-foreground/80 sm:text-[21px]"
          >
            Discharge instructions, by voice.
            <br />
            Heard at home, in the patient's own language.
          </p>

          <nav
            style={{ animationDelay: "240ms" }}
            aria-label="Choose your role"
            className="animate-rise mt-9 flex flex-wrap items-center gap-x-6 gap-y-3"
          >
            <Link
              to="/login?role=doctor"
              className="inline-flex h-[52px] items-center gap-2 rounded-full bg-primary px-7 text-[16px] font-semibold text-primary-foreground shadow-[0_12px_26px_-12px_oklch(0.39_0.065_163/0.8)] transition-colors hover:bg-[oklch(0.34_0.06_163)]"
            >
              I'm a doctor <ArrowRight className="size-4" aria-hidden />
            </Link>
            <Link
              to="/login?role=patient"
              className="inline-flex items-center gap-1.5 text-[16px] font-semibold text-foreground/80 underline-offset-[6px] hover:text-foreground hover:underline"
            >
              I'm a patient <ArrowRight className="size-4" aria-hidden />
            </Link>
          </nav>

          <div
            style={{ animationDelay: "320ms" }}
            className="animate-rise mt-9 flex flex-wrap items-center gap-x-4 gap-y-2 text-[14px] text-foreground/65"
          >
            <span className="inline-flex items-center gap-2">
              <MessageCircle className="size-4" aria-hidden /> Works on WhatsApp and SMS. No app to install.
            </span>
            <ModeBadge warningsOnly />
          </div>
        </div>

        <div
          style={{ animationDelay: "200ms" }}
          className="animate-rise relative hidden pt-[130px] pb-10 sm:block lg:pt-[150px] lg:pb-0"
        >
          {/* A doctor at the bedside, faded behind the product */}
          <div aria-hidden className="absolute top-0 -right-6 left-[6%] -z-10 overflow-hidden rounded-[30px]">
            <img
              src="/images/hero-doctor.jpg"
              alt=""
              className="aspect-[16/10] w-full object-cover object-[center_25%] opacity-75 saturate-[0.85] [mask-image:linear-gradient(to_bottom,black_45%,transparent_92%)]"
            />
            <div className="absolute inset-0 bg-[oklch(0.95_0.03_150/0.25)] mix-blend-soft-light" />
          </div>
          <HeroDemo />
        </div>

        {/* Phones: the same photo, as a soft card under the buttons */}
        <div
          aria-hidden
          className="animate-rise relative -mt-4 overflow-hidden rounded-[26px] sm:hidden"
          style={{ animationDelay: "320ms" }}
        >
          <img
            src="/images/hero-doctor.jpg"
            alt=""
            className="aspect-[16/11] w-full object-cover object-[center_30%] opacity-85 saturate-[0.85]"
          />
          <div className="absolute inset-0 bg-[linear-gradient(180deg,transparent_55%,oklch(0.965_0.018_120/0.6))]" />
        </div>
      </Container>
    </section>
  );
}

/* ---- Ticker -------------------------------------------------------------------------------- */

const TICKER = [
  "ಕನ್ನಡ",
  "Kannada",
  "हिंदी",
  "Hindi",
  "தமிழ்",
  "Tamil",
  "English",
  "WhatsApp or SMS",
  "No app to install",
  "Approved by the doctor",
  "Carers included",
];

function Ticker() {
  const row = (copy: string) =>
    TICKER.map((t) => (
      <span key={`${copy}-${t}`} className="flex items-center gap-8 px-4">
        <span>{t}</span>
        <span className="size-1 rounded-full bg-foreground/25" />
      </span>
    ));
  return (
    <div aria-hidden className="overflow-hidden border-b border-black/[0.06] py-5 text-[15px] text-foreground/60">
      <div className="animate-marquee flex w-max">
        {row("a")}
        {row("b")}
      </div>
    </div>
  );
}

/* ---- Patients: real words, real languages ---------------------------------------------------- */

const PATIENTS = [
  {
    name: "Murugan, 55",
    care: "Cataract surgery · Tamil",
    tone: "bg-[oklch(0.93_0.035_25)]",
    lang: "ta",
    native: "கண் ரொம்ப சிவப்பா இருக்கு, வலிக்குது.",
    english: "My eye is very red and it hurts.",
    tag: "Alert",
    tagClass: "bg-red-600 text-white",
    day: "Day 3",
    photo: "/images/patient-morning.webp",
    shape: "-right-16 -bottom-20 size-64 rounded-full bg-[oklch(0.72_0.1_40)]",
    accent: "bg-red-600",
    Art: EyeDropsArt,
    note: "Day 3. Marked as an alert and sent to the top of Dr. Priya's list. Murugan was told to come in today.",
  },
  {
    name: "Sunita, 29",
    care: "C-section · Hindi",
    tone: "bg-[oklch(0.94_0.05_85)]",
    lang: "hi",
    native: "टांकों के पास बहुत खुजली हो रही है, और कुछ नहीं।",
    english: "There is a lot of itching near the stitches, nothing else.",
    tag: "Minor",
    tagClass: "bg-amber-400 text-amber-950",
    day: "Day 5",
    photo: "/images/hero-botanical.webp",
    shape: "-top-20 -right-16 size-60 rounded-full bg-[oklch(0.86_0.1_80)]",
    accent: "bg-amber-500",
    Art: PhoneRemedyArt,
    note: "Day 5. Read and sorted as minor. She had already answered which signs mean coming back today.",
  },
  {
    name: "Ramesh, 68",
    care: "Cataract surgery · Kannada",
    tone: "bg-[oklch(0.93_0.03_150)]",
    lang: "kn",
    native: "ಆಪರೇಷನ್ ಆದ ಕಣ್ಣನ್ನು ಉಜ್ಜಬೇಡಿ ಅಥವಾ ಒತ್ತಬೇಡಿ.",
    english: "Do not rub or press the operated eye.",
    tag: "Your turn",
    tagClass: "bg-primary text-primary-foreground",
    day: "Day 1",
    photo: "/images/ward-light.webp",
    shape: "-right-6 -bottom-24 h-64 w-40 rounded-t-full bg-[oklch(0.78_0.07_155)]",
    accent: "bg-primary",
    Art: CheckupArt,
    note: "Not discharged yet. Dictate his discharge in the demo and hear his care card in Kannada.",
  },
];

function Patients() {
  return (
    <section id="patients" className="relative isolate scroll-mt-24 overflow-hidden py-24 sm:py-32">
      <div aria-hidden className="pointer-events-none absolute inset-0 -z-10">
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_80%_60%_at_20%_0%,oklch(0.93_0.03_150),transparent_70%),radial-gradient(ellipse_70%_60%_at_90%_100%,oklch(0.94_0.05_82),transparent_70%)]" />
        <div
          className="animate-grain absolute -inset-[50%] opacity-[0.35] mix-blend-multiply"
          style={{ backgroundImage: GRAIN }}
        />
      </div>
      <Container>
        <div data-reveal className="grid gap-6 lg:grid-cols-[1fr_auto] lg:items-end">
          <h2 className="max-w-[16ch] font-display text-[40px] leading-[1.05] font-medium tracking-[-0.025em] sm:text-[56px]">
            Three patients. Three languages. One doctor.
          </h2>
          <p className="max-w-md text-[17px] leading-relaxed text-muted-foreground">
            Patients answer in their own words, by voice. The doctor reads it in English, already sorted by how urgent it is.
          </p>
        </div>

        <div className="-mx-5 mt-12 flex snap-x snap-mandatory gap-4 overflow-x-auto scroll-px-5 px-5 pb-3 [scrollbar-width:none] sm:-mx-8 sm:scroll-px-8 sm:px-8 lg:mx-0 lg:mt-14 lg:grid lg:grid-cols-3 lg:gap-5 lg:overflow-visible lg:px-0 lg:pb-0 [&::-webkit-scrollbar]:hidden">
          {PATIENTS.map((p, i) => (
            <article
              key={p.name}
              data-reveal
              style={delay(i * 90)}
              className="flex w-[84%] max-w-[380px] shrink-0 snap-start flex-col lg:w-auto lg:max-w-none"
            >
              <div
                className={cn(
                  "relative isolate flex aspect-[4/4.3] flex-col sm:aspect-[4/3.4] overflow-hidden rounded-[22px] p-6 sm:p-7",
                  p.tone,
                )}
              >
                <img
                  src={p.photo}
                  alt=""
                  aria-hidden
                  className="absolute inset-0 -z-10 size-full object-cover opacity-50 mix-blend-multiply"
                />
                <span aria-hidden className={cn("animate-float absolute -z-10 opacity-90", p.shape)} />
                <p.Art className="animate-float absolute top-5 -right-1 w-[42%] sm:top-7 sm:w-[50%] lg:top-5 lg:w-[34%] xl:top-7 xl:w-[50%] drop-shadow-[0_14px_18px_rgb(41_37_30/0.18)] [animation-duration:9s]" />
                <span className={cn("w-fit rounded-full px-3 py-1 text-[12px] font-semibold", p.tagClass)}>{p.tag}</span>
                <div
                  aria-hidden
                  className="mt-5 flex w-fit items-center gap-2.5 rounded-full bg-white/85 py-1.5 pr-4 pl-1.5 shadow-sm backdrop-blur-sm"
                >
                  <span className={cn("grid size-8 place-items-center rounded-full text-white", p.accent)}>
                    <Play className="size-3.5 fill-current" />
                  </span>
                  <span className="flex h-5 items-center gap-[3px]">
                    {[6, 11, 16, 9, 14, 7, 12, 17, 8, 13].map((h, j) => (
                      <span
                        key={j}
                        style={{ height: h, animationDelay: `${j * 80}ms` }}
                        className={cn("w-[3px] animate-pulse rounded-full", p.accent)}
                      />
                    ))}
                  </span>
                  <span className="text-[12.5px] font-semibold text-foreground/70">{p.day}</span>
                </div>
                <p
                  lang={p.lang}
                  className="mt-auto text-[23px] leading-[1.35] font-medium text-foreground/90 sm:text-[25px] lg:text-[21px] xl:text-[25px]"
                >
                  {p.native}
                </p>
              </div>
              <div className="px-1 pt-5">
                <p className="font-display text-[21px] leading-snug">"{p.english}"</p>
                <p className="mt-4 text-[14px] font-semibold">{p.name}</p>
                <p className="text-[14px] text-muted-foreground">{p.care}</p>
                <p className="mt-3 border-t border-black/[0.07] pt-3 text-[14px] leading-relaxed text-muted-foreground">
                  {p.note}
                </p>
              </div>
            </article>
          ))}
        </div>
        <p className="mt-3 flex items-center gap-1.5 text-[13px] font-medium text-foreground/60 lg:hidden">
          Swipe to meet all three <ArrowRight className="size-3.5" aria-hidden />
        </p>
      </Container>
    </section>
  );
}

/* ---- Product: the doctor's screen ------------------------------------------------------------ */

/* ---- For doctors: the live ward lives in LiveWard.tsx -------------------------------------- */

/* ---- Safety -------------------------------------------------------------------------------- */

const RULES = [
  {
    title: "The doctor approves",
    text: "Nothing reaches a patient without the doctor's approval. Only safety messages go out on their own.",
  },
  {
    title: "Remedies come from the template",
    text: "Advice comes only from the doctor's own template, written by the doctor. CareVoice never diagnoses.",
  },
  {
    title: "When unsure, it escalates",
    text: "If something might be a warning sign, it is treated as one, and the doctor hears about it first.",
  },
  {
    title: "Help is one tap away",
    text: "Patients and carers can call the hospital straight from the card, at any hour.",
  },
];

function Safety() {
  return (
    <section id="safety" className="scroll-mt-24 px-2 sm:px-3">
      <div className={cn(DARK, "relative isolate overflow-hidden rounded-[32px] py-20 text-white sm:py-28")}>
        {/* A quiet clinic corridor, tinted into the green and faded away from the text */}
        <div aria-hidden className="pointer-events-none absolute inset-0 -z-10">
          <img
            src="/images/auth-clinic.webp"
            alt=""
            loading="lazy"
            className="absolute inset-y-0 right-0 h-full w-full object-cover object-[center_40%] opacity-[0.35] mix-blend-luminosity [mask-image:linear-gradient(to_right,transparent_5%,black_60%)] lg:w-[70%]"
          />
          <div className="absolute inset-0 bg-[linear-gradient(90deg,oklch(0.24_0.04_168)_20%,oklch(0.24_0.04_168/0.55)_60%,oklch(0.24_0.04_168/0.35))] max-lg:bg-[linear-gradient(180deg,oklch(0.24_0.04_168/0.6),oklch(0.24_0.04_168/0.92)_70%)]" />
          <div className="absolute -bottom-40 -left-32 size-[520px] rounded-full bg-[oklch(0.86_0.1_80/0.1)] blur-3xl" />
        </div>

        <Container>
          <div className="grid gap-14 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-20">
            <div data-reveal>
              <p className="text-[13px] font-semibold tracking-[0.16em] text-[oklch(0.86_0.1_80)] uppercase">Safety</p>
              <h2 className="mt-4 font-display text-[38px] leading-[1.06] font-normal tracking-[-0.02em] sm:text-[56px]">
                CareVoice never diagnoses. <span className="text-[oklch(0.86_0.1_80)] italic">The doctor stays in charge.</span>
              </h2>

              {/* The approval line: a quiet three-stop path with the doctor's sign-off in the middle */}
              <ol className="mt-12 flex flex-col gap-0 text-[15px]">
                {[
                  ["Dictated", "In plain English, at the bedside"],
                  ["Approved by the doctor", "Read, checked and signed off"],
                  ["Heard by the patient", "In their own language, at home"],
                ].map(([label, sub], i) => (
                  <li key={label} className="relative flex gap-4 pb-6 last:pb-0">
                    {i < 2 && <span aria-hidden className="absolute top-6 bottom-0 left-[11px] w-px bg-white/20" />}
                    <span
                      aria-hidden
                      className={cn(
                        "relative mt-0.5 grid size-6 shrink-0 place-items-center rounded-full",
                        i === 1 ? "bg-[oklch(0.86_0.1_80)] text-[oklch(0.24_0.04_168)]" : "ring-1 ring-white/35",
                      )}
                    >
                      {i === 1 ? <Check className="size-3.5" /> : <span className="size-1.5 rounded-full bg-white/60" />}
                    </span>
                    <span>
                      <span className={cn("block font-semibold", i === 1 && "text-[oklch(0.86_0.1_80)]")}>{label}</span>
                      <span className="block text-white/65">{sub}</span>
                    </span>
                  </li>
                ))}
              </ol>
            </div>

            {/* The four rules, set like a printed page: numbers, rules and plain text, no boxes */}
            <ol className="grid content-center gap-x-10 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
              {RULES.map((r, i) => (
                <li key={r.title} data-reveal style={delay(i * 70)} className="border-t border-white/15 py-6">
                  <span className="font-display text-[30px] leading-none text-[oklch(0.86_0.1_80)] italic">0{i + 1}</span>
                  <h3 className="mt-3 text-[18px] font-semibold">{r.title}</h3>
                  <p className="mt-2 max-w-sm text-[15.5px] leading-relaxed text-white/75">{r.text}</p>
                </li>
              ))}
            </ol>
          </div>
        </Container>
      </div>
    </section>
  );
}

/* ---- FAQ ----------------------------------------------------------------------------------- */

const FAQ = [
  [
    "Does CareVoice give medical advice?",
    "No. It carries the doctor's own instructions to the patient and the patient's words back to the doctor. Remedies come only from the doctor's template, and the doctor approves every care card before it is sent.",
  ],
  [
    "What does a patient need?",
    "A phone that can open a link from WhatsApp or SMS. There is no app to install and no password to remember.",
  ],
  [
    "Which languages does it speak?",
    "Kannada, Hindi, Tamil and English. Every part of the care card can be read aloud, and patients can answer by voice.",
  ],
  [
    "What happens when a patient reports a warning sign?",
    "The report is marked as an alert and goes to the top of the doctor's list. The patient is told, in their language, to come to the hospital today, with a button to call. When it is unclear, CareVoice escalates.",
  ],
  [
    "Can family members use it?",
    "Yes. Each carer gets their own private link to the same card, in their own language, and can send reports too.",
  ],
];

const DEMO_FAQ: [string, string] = [
  "Can I try it without an account?",
  "Yes. The demo ward needs no account and no API keys. Sign in as the demo doctor, discharge Ramesh, then open his care card.",
];

const ACCOUNT_FAQ: [string, string] = [
  "Who can sign in?",
  "Doctors, nurses and admins sign in with the account their hospital admin gives them. Patients and carers never need an account: they open the private link the doctor sends after discharge.",
];

function Faq() {
  const items = [...FAQ, useDemoOpen() ? DEMO_FAQ : ACCOUNT_FAQ];
  return (
    <section id="faq" className="scroll-mt-24 py-20 sm:py-28">
      <Container className="grid gap-10 lg:grid-cols-[minmax(0,0.75fr)_minmax(0,1.25fr)] lg:gap-16">
        <div data-reveal className="lg:sticky lg:top-28 lg:self-start">
          <h2 className="font-display text-[38px] leading-[1.05] font-normal tracking-[-0.025em] sm:text-[52px]">
            Questions, <span className="text-[oklch(0.39_0.065_163)] italic">answered.</span>
          </h2>
          <p className="mt-4 max-w-sm text-[16px] leading-relaxed text-foreground/70">
            The short version: the doctor stays in charge, and the patient never needs to read English.
          </p>
          <div className="mt-8 hidden rounded-3xl bg-[oklch(0.93_0.03_150)] p-6 lg:block">
            <p className="font-display text-[22px] leading-snug">Easier to see it than read about it.</p>
            <Link
              to="/how-it-works"
              className="mt-4 inline-flex h-11 items-center gap-2 rounded-full bg-foreground px-5 text-[14.5px] font-semibold text-background transition-colors hover:bg-foreground/85"
            >
              Take the two-minute tour
              <ArrowRight className="size-4" aria-hidden />
            </Link>
          </div>
        </div>
        <div data-reveal style={delay(80)} className="flex flex-col gap-2.5">
          {items.map(([q, a], i) => (
            <details
              key={q}
              open={i === 0}
              className="group rounded-2xl bg-white shadow-[0_1px_2px_rgb(0_0_0/0.04)] ring-1 ring-black/[0.04] transition-shadow open:shadow-[0_12px_30px_-14px_rgb(0_0_0/0.18)]"
            >
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 px-5 py-5 text-[16.5px] font-semibold sm:px-6 sm:text-[17.5px] [&::-webkit-details-marker]:hidden">
                {q}
                <span className="grid size-8 shrink-0 place-items-center rounded-full bg-[oklch(0.965_0.004_90)] transition-colors group-open:bg-foreground group-open:text-background">
                  <Plus className="size-4 transition-transform duration-300 group-open:rotate-45" aria-hidden />
                </span>
              </summary>
              <p className="px-5 pb-5 text-[15.5px] leading-relaxed text-foreground/75 sm:px-6 sm:pb-6">{a}</p>
            </details>
          ))}
        </div>
      </Container>
    </section>
  );
}

/* ---- Final call to action + footer ------------------------------------------------------------ */

function FinalCta() {
  const demo = useDemoOpen();
  return (
    <section className="px-2 sm:px-3">
      <div className="relative isolate overflow-hidden rounded-[32px] bg-[oklch(0.39_0.065_163)] px-6 py-20 text-center text-white sm:py-28">
        <div aria-hidden className="pointer-events-none absolute inset-0 -z-10">
          <div className="animate-float absolute -top-36 -left-28 size-[220px] rounded-full bg-[oklch(0.86_0.1_80)] opacity-90 sm:-top-28 sm:-left-20 [animation-duration:16s] sm:size-[380px]" />
          <div className="animate-float absolute -right-12 -bottom-28 h-[200px] w-[110px] rounded-t-full sm:-right-10 sm:-bottom-10 bg-[oklch(0.72_0.1_40)] [animation-delay:-6s] [animation-duration:19s] sm:h-[340px] sm:w-[180px]" />
        </div>
        <h2
          data-reveal
          className="mx-auto max-w-[16ch] font-display text-[40px] leading-[1.05] font-normal tracking-[-0.025em] sm:text-[64px]"
        >
          See the whole loop in <span className="italic">two minutes.</span>
        </h2>
        <p data-reveal style={delay(60)} className="mx-auto mt-5 max-w-lg text-[17px] leading-relaxed text-white/80">
          {demo
            ? "Discharge a patient as Dr. Priya, then open Ramesh's care card and hear it in Kannada."
            : "Sign in with your hospital account, discharge a patient, then open their care card and hear it in their language."}
        </p>
        <div
          data-reveal
          style={delay(120)}
          className="mx-auto mt-9 flex max-w-sm flex-col gap-3 sm:max-w-none sm:flex-row sm:justify-center"
        >
          <Link
            to="/login?role=doctor"
            className="inline-flex h-[52px] items-center justify-center gap-2 rounded-full bg-white px-7 text-[16px] font-semibold text-foreground transition-transform hover:-translate-y-0.5"
          >
            {demo ? "Open the demo ward" : "Staff sign in"}
            <ArrowRight className="size-4" aria-hidden />
          </Link>
          <Link
            to="/how-it-works"
            className="inline-flex h-[52px] items-center justify-center rounded-full bg-white/10 px-7 text-[16px] font-semibold ring-1 ring-white/30 transition-colors hover:bg-white/15"
          >
            See how it works
          </Link>
        </div>
      </div>
    </section>
  );
}

const FOOTER_LINKS: { label: string; href?: string; to?: string }[] = [
  { label: "For doctors", href: "#product" },
  { label: "For patients", href: "#care-card" },
  { label: "Safety", href: "#safety" },
  { label: "FAQ", href: "#faq" },
  { label: "Guided tour", to: "/how-it-works" },
  { label: "Sign in", to: "/login" },
];

function SiteFooter() {
  return (
    <footer className="pt-10 pb-8">
      <Container>
        <div className="flex flex-col gap-5 border-t border-black/[0.08] pt-8 md:flex-row md:items-center md:justify-between">
          <Wordmark />
          <nav aria-label="Footer" className="flex flex-wrap gap-x-5 gap-y-2 text-[14px] text-foreground/75">
            {FOOTER_LINKS.map((l) =>
              l.to ? (
                <Link key={l.label} to={l.to} className="hover:text-foreground">
                  {l.label}
                </Link>
              ) : (
                <a key={l.label} href={l.href} className="hover:text-foreground">
                  {l.label}
                </a>
              ),
            )}
          </nav>
        </div>
        <p className="mt-5 text-[13px] text-foreground/60">
          This app does not replace your doctor. In an emergency, go to the nearest hospital.
        </p>
      </Container>
    </footer>
  );
}
