import { useReducedMotion } from "@/shared/useReducedMotion";
import { Play, Stethoscope } from "lucide-react";
import { useEffect, useState } from "react";
import { cn } from "@/shared/lib/utils";
import { Waveform } from "@/shared/Waveform";

/**
 * One instruction per scene: what the doctor says in English, and what the patient hears in their
 * own language. Every line is the doctor-approved wording from the demo seed templates.
 */
const SCENES = [
  {
    lang: "kn",
    language: "ಕನ್ನಡ",
    patient: "Ramesh",
    care: "After cataract surgery",
    said: "Do not rub or press the operated eye.",
    heard: "ಆಪರೇಷನ್ ಆದ ಕಣ್ಣನ್ನು ಉಜ್ಜಬೇಡಿ ಅಥವಾ ಒತ್ತಬೇಡಿ",
  },
  {
    lang: "hi",
    language: "हिंदी",
    patient: "Sunita",
    care: "After a C-section",
    said: "Do not lift anything heavier than your baby for 6 weeks.",
    heard: "छह हफ़्ते तक बच्चे से भारी कुछ न उठाएँ",
  },
  {
    lang: "ta",
    language: "தமிழ்",
    patient: "Murugan",
    care: "After cataract surgery",
    said: "Wash your hands, then put the eye drops as prescribed.",
    heard: "கைகளைக் கழுவி, சொன்னபடி கண் சொட்டு மருந்து போடுங்கள்",
  },
  {
    lang: "kn",
    language: "ಕನ್ನಡ",
    patient: "Ramesh",
    care: "After cataract surgery",
    said: "Wear the eye shield while sleeping for 1 week.",
    heard: "ಒಂದು ವಾರ ಮಲಗುವಾಗ ಕಣ್ಣಿನ ಕವಚ ಧರಿಸಿ",
  },
  {
    lang: "hi",
    language: "हिंदी",
    patient: "Sunita",
    care: "After a C-section",
    said: "Keep the wound clean and dry.",
    heard: "टांकों को साफ़ और सूखा रखें",
  },
  {
    lang: "ta",
    language: "தமிழ்",
    patient: "Murugan",
    care: "After cataract surgery",
    said: "Wear dark glasses when you go outside.",
    heard: "வெளியே செல்லும்போது கருப்புக் கண்ணாடி அணியுங்கள்",
  },
  {
    lang: "kn",
    language: "ಕನ್ನಡ",
    patient: "Ramesh",
    care: "After cataract surgery",
    said: "Your eye check-up is tomorrow. Please come to the hospital.",
    heard: "ನಾಳೆ ನಿಮ್ಮ ಕಣ್ಣಿನ ತಪಾಸಣೆ ಇದೆ. ದಯವಿಟ್ಟು ಆಸ್ಪತ್ರೆಗೆ ಬನ್ನಿ.",
  },
  {
    lang: "hi",
    language: "हिंदी",
    patient: "Sunita",
    care: "After a C-section",
    said: "Walk a little several times a day.",
    heard: "दिन में कई बार थोड़ा-थोड़ा चलें",
  },
  {
    lang: "ta",
    language: "தமிழ்",
    patient: "Murugan",
    care: "After cataract surgery",
    said: "Do not let water or soap into the eye for 1 week.",
    heard: "ஒரு வாரம் கண்ணில் தண்ணீர் அல்லது சோப்பு படாமல் பாருங்கள்",
  },
] as const;

/** The languages, in the order they first play. */
const LANGS = [
  { lang: "kn", language: "ಕನ್ನಡ" },
  { lang: "hi", language: "हिंदी" },
  { lang: "ta", language: "தமிழ்" },
] as const;

const SCENE_MS = 6000;
/** When the patient's bubble starts, after the doctor has spoken (ms). */
const HEARD_AT = 1500;

/** Words that settle in one after another. */
function Words({ text, start = 0, step = 70 }: { text: string; start?: number; step?: number }) {
  return (
    <>
      {text.split(" ").map((word, i, all) => (
        <span key={i}>
          <span className="animate-word" style={{ animationDelay: `${start + i * step}ms` }}>
            {word}
          </span>
          {i < all.length - 1 && " "}
        </span>
      ))}
    </>
  );
}

/** A shape that drifts slowly, each on its own clock. */
function Shape({ className, delay = 0, duration = 14 }: { className: string; delay?: number; duration?: number }) {
  return (
    <div
      className={cn("animate-float absolute", className)}
      style={{ animationDelay: `${delay}s`, animationDuration: `${duration}s` }}
    />
  );
}

/**
 * Colour-block composition, sized in container units so it scales with the panel. Decorative.
 * `headline` shows "Speak once. They understand." and its line; leave it off where the page
 * already says it.
 */
export function VoiceStory({ className, headline = true }: { className?: string; headline?: boolean }) {
  const reduced = useReducedMotion();
  const [n, setN] = useState(0);
  useEffect(() => {
    if (reduced) return;
    const timer = window.setInterval(() => setN((i) => (i + 1) % SCENES.length), SCENE_MS);
    return () => window.clearInterval(timer);
  }, [reduced]);
  const scene = SCENES[n]!;

  return (
    <aside aria-hidden className={cn("@container relative overflow-hidden rounded-[32px] bg-[oklch(0.93_0.03_150)]", className)}>
      {/* Shapes */}
      <Shape className="-bottom-[12cqw] -left-[12cqw] size-[68cqw] rounded-full bg-primary" duration={18} />
      <Shape className="-top-[8cqw] -right-[10cqw] size-[50cqw] rounded-full bg-[oklch(0.86_0.1_80)]" delay={-5} duration={16} />
      <Shape
        className="right-[12cqw] -bottom-[2cqw] h-[57cqw] w-[34cqw] rounded-t-full bg-[oklch(0.72_0.1_40)]"
        delay={-9}
        duration={20}
      />
      <Shape className="top-[22cqw] left-[39cqw] size-[16cqw] rounded-full bg-[oklch(0.985_0.006_85)]" delay={-3} duration={12} />

      {/* Sound travelling from the doctor to the patient, pulsing once the doctor has spoken. */}
      <svg
        key={`arcs-${n}`}
        className="absolute top-[20cqw] left-[50cqw] w-[26cqw]"
        viewBox="0 0 200 160"
        fill="none"
        stroke="oklch(0.27 0.045 168)"
        strokeWidth="5"
        strokeLinecap="round"
      >
        {["M20 40 q30 40 0 80", "M50 20 q50 60 0 120", "M80 0 q70 80 0 160"].map((d, i) => (
          <path key={d} d={d} className="animate-arc" style={{ animationDelay: `${600 + i * 180}ms` }} />
        ))}
      </svg>

      {/* What the doctor says */}
      <div
        key={`said-${n}`}
        className="animate-bubble absolute top-[7cqw] left-[6cqw] max-w-[46cqw] rounded-[26px] rounded-bl-md bg-white px-6 py-5 shadow-[0_24px_50px_-22px_rgb(41_37_30/0.35)]"
      >
        <p className="flex items-center gap-2 text-[11px] font-semibold tracking-[0.16em] text-muted-foreground uppercase">
          <Stethoscope className="size-3.5 text-primary" /> The doctor says
        </p>
        <p className="mt-2 font-display text-[clamp(18px,2.9cqw,25px)] leading-snug">
          “<Words text={scene.said} start={150} />”
        </p>
      </div>

      {/* What the patient hears */}
      <div
        key={`heard-${n}`}
        className="animate-bubble absolute top-[40cqw] right-[6cqw] max-w-[50cqw] rounded-[26px] rounded-br-md bg-[oklch(0.27_0.045_168)] px-6 py-5 text-white shadow-[0_24px_50px_-22px_rgb(0_0_0/0.5)]"
        style={{ animationDelay: `${HEARD_AT}ms` }}
      >
        <div className="flex items-center gap-3">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-white/15">
            <Play className="size-4 translate-x-px fill-current" />
          </span>
          <p className="flex-1 text-[11px] font-semibold tracking-[0.16em] text-white/65 uppercase">
            {scene.patient} hears it in <span className="tracking-normal normal-case text-white">{scene.language}</span>
          </p>
          <Waveform bars={6} className="h-5 text-white/60" />
        </div>
        <p lang={scene.lang} className="mt-3 text-[clamp(17px,2.6cqw,23px)] leading-snug font-semibold">
          <Words text={scene.heard} start={HEARD_AT + 250} step={110} />
        </p>
        <p className="mt-2 text-[12px] text-white/55">{scene.care} · approved by the doctor</p>
      </div>

      {/* Headline, the line under it, and which language is playing */}
      <div className="absolute right-[6cqw] bottom-[6cqw] left-[6cqw] text-white">
        <div className="mb-[3cqw] flex gap-2">
          {LANGS.map((l) => (
            <span
              key={l.lang}
              lang={l.lang}
              className={cn(
                "rounded-full px-3 py-1 text-[13px] font-medium transition-all duration-500",
                l.lang === scene.lang ? "bg-white text-primary" : "bg-white/12 text-white/75 ring-1 ring-white/20",
              )}
            >
              {l.language}
            </span>
          ))}
          <span className="ml-2 self-center font-mono text-[12px] tracking-wider text-white/70 tabular-nums">
            {String(n + 1).padStart(2, "0")} / {String(SCENES.length).padStart(2, "0")}
          </span>
        </div>
        {headline && (
          <>
            <p className="font-display text-[clamp(40px,8cqw,66px)] leading-[0.95] tracking-tight">
              Speak once.
              <br />
              <span className="italic">They understand.</span>
            </p>
            <p className="mt-[2cqw] max-w-[44cqw] text-[clamp(14px,1.8cqw,16px)] leading-relaxed text-white/85">
              The doctor says it once, in English. Each patient hears it in their own language, at home, as often as they need.
            </p>
          </>
        )}
      </div>
    </aside>
  );
}
