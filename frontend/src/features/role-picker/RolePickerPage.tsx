import { AlertTriangle, ArrowRight, Languages, Mic, ShieldCheck, Siren, Volume2 } from "lucide-react";
import { Link } from "react-router-dom";
import { Waveform } from "@/shared/Waveform";


type Role = { to: string; title: string; description: string; who: string };

const ROLES: Role[] = [
  {
    to: "/login?role=doctor",
    who: "For the care team",
    title: "I'm a doctor",
    description: "Dictate a discharge in one sentence, approve it, and read reports in English.",
  },
  {
    to: "/login?role=patient",
    who: "For patients and carers",
    title: "I'm a patient",
    description: "Hear your care instructions in your language, and talk to tell us how you feel.",
  },
];

const FACTS = [
  { icon: Languages, text: "Kannada, Hindi, Tamil and English" },
  { icon: ShieldCheck, text: "Nothing reaches a patient without the doctor's approval" },
  { icon: Siren, text: "Warning signs reach the doctor first" },
];

/** A picture of the product: the patient's phone, and the alert the doctor gets. Decorative. */
function ProductPreview() {
  return (
    <div aria-hidden className="relative mx-auto w-full max-w-[22rem] lg:mr-4">
      <div className="absolute inset-8 rounded-[3rem] bg-[radial-gradient(circle,oklch(0.75_0.1_165/0.45),transparent_70%)] blur-2xl" />
      <div className="glass relative rounded-[2.6rem] p-2.5">
        <div className="overflow-hidden rounded-[2.1rem] bg-[oklch(0.975_0.005_85)]" lang="kn">
          <div className="flex items-center justify-between px-5 pt-4 pb-2 text-[11px] font-medium text-muted-foreground">
            <span>9:41</span>
            <span className="h-1.5 w-14 rounded-full bg-black/80" />
            <span>100%</span>
          </div>
          <div className="flex flex-col gap-3 px-4 pb-5">
            <span className="inline-flex w-fit items-center gap-1.5 rounded-full bg-white/80 px-2.5 py-0.5 text-[11px] text-muted-foreground ring-1 ring-black/5">
              <span className="size-1.5 rounded-full bg-emerald-500" /> ಚೇತರಿಕೆಯ 3ನೇ ದಿನ
            </span>
            <p className="font-display text-3xl leading-none font-medium tracking-tight">Ramesh</p>
            <div className="rounded-2xl border-l-4 border-red-600 bg-red-50 p-3 ring-1 ring-red-100">
              <p className="flex items-start gap-1.5 text-[13px] font-semibold text-red-900">
                <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-red-600" />
                ಇವುಗಳಲ್ಲಿ ಯಾವುದಾದರೂ ಆದರೆ ಇಂದೇ ಆಸ್ಪತ್ರೆಗೆ ಬನ್ನಿ
              </p>
              <ul className="mt-2 space-y-1 text-[12px] text-red-950">
                <li>• ಕಣ್ಣು ಹೆಚ್ಚು ಕೆಂಪಾಗುತ್ತಿದ್ದರೆ</li>
                <li>• ದೃಷ್ಟಿ ಇದ್ದಕ್ಕಿದ್ದಂತೆ ಕಡಿಮೆಯಾದರೆ</li>
              </ul>
              <span className="mt-2.5 inline-flex items-center gap-1.5 rounded-full bg-white px-2.5 py-1 text-[11px] font-medium text-red-900 ring-1 ring-red-200">
                <Volume2 className="size-3" /> ಕೇಳಿ
              </span>
            </div>
            <div className="glow-primary flex items-center gap-3 rounded-2xl bg-gradient-to-br from-[oklch(0.46_0.075_163)] to-[oklch(0.32_0.05_170)] p-3 text-white">
              <span className="flex size-9 items-center justify-center rounded-full bg-white/15">
                <Mic className="size-4" />
              </span>
              <span className="flex-1 text-[13px] font-semibold">ನಿಮಗೆ ಹೇಗೆ ಅನಿಸುತ್ತಿದೆ?</span>
              <Waveform bars={6} className="h-5 text-white/50" />
            </div>
          </div>
        </div>
      </div>

      <div className="glass animate-rise absolute -bottom-16 -left-6 w-60 rounded-2xl p-3.5 sm:-left-20" style={{ animationDelay: "0.4s" }}>
        <div className="flex items-center gap-2">
          <span className="flex size-6 items-center justify-center rounded-full bg-red-600 text-white">
            <Siren className="size-3.5" />
          </span>
          <span className="text-[12px] font-semibold">New alert · Murugan</span>
          <span className="ml-auto text-[11px] text-muted-foreground">now</span>
        </div>
        <p className="mt-2 text-[12px] leading-snug text-muted-foreground">
          “My eye is very red and it hurts.” Day 3 after cataract surgery.
        </p>
      </div>
      <div className="glass animate-rise absolute -top-5 -right-4 rounded-2xl px-3 py-2 sm:-right-10" style={{ animationDelay: "0.2s" }}>
        <p className="text-[11px] text-muted-foreground">Doctor dictated</p>
        <p className="text-[13px] font-semibold">One sentence</p>
      </div>
    </div>
  );
}

/** The main screen: what CareVoice is, and a door for each side. */
export function RolePickerPage() {
  return (
    <>
    <div className="grid flex-1 items-center gap-14 py-12 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)] lg:py-16">
      <div className="flex flex-col gap-9">
        <div>
          <p className="glass inline-flex items-center gap-2 rounded-full px-3 py-1 text-[13px] font-medium text-primary">
            <Waveform bars={4} className="h-3.5" /> Post-discharge care, by voice
          </p>
          <h1 className="mt-5 font-display text-[46px] leading-[1.02] font-medium tracking-tight sm:text-[64px]">
            The doctor speaks once. <span className="text-gradient italic">The patient understands.</span>
          </h1>
          <p className="mt-5 max-w-xl text-lg text-pretty text-muted-foreground">
            Spoken discharge instructions in the patient's language, and symptom reports that come back to the doctor
            in English.
          </p>
        </div>

        <nav aria-label="Choose your role" className="grid gap-3 sm:grid-cols-2">
          {ROLES.map(({ to, who, title, description }) => (
            <Link
              key={to}
              to={to}
              className="glass group flex flex-col gap-2 rounded-3xl p-6 outline-none transition-all hover:-translate-y-0.5 hover:bg-white/80 focus-visible:ring-[3px] focus-visible:ring-ring/40"
            >
              <span className="text-[13px] text-muted-foreground">{who}</span>
              <span className="flex items-center justify-between gap-4">
                <span className="font-display text-[28px] leading-tight font-medium tracking-tight">{title}</span>
                <span className="glow-primary flex size-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[oklch(0.46_0.075_163)] to-primary text-primary-foreground transition-transform group-hover:translate-x-1">
                  <ArrowRight className="size-5" aria-hidden />
                </span>
              </span>
              <span className="text-[15px] text-muted-foreground">{description}</span>
            </Link>
          ))}
        </nav>

        <ul className="glass flex w-fit flex-col gap-3 rounded-2xl px-5 py-3 text-[14px] text-foreground/80 sm:flex-row sm:flex-wrap sm:gap-x-7 sm:rounded-full">
          {FACTS.map(({ icon: Icon, text }) => (
            <li key={text} className="flex items-center gap-2">
              <Icon className="size-4 text-primary" aria-hidden /> {text}
            </li>
          ))}
        </ul>

        <Link
          to="/how-it-works"
          className="group inline-flex w-fit items-center gap-2 text-[15px] font-semibold text-primary underline-offset-4 hover:underline"
        >
          <span className="flex size-8 items-center justify-center rounded-full bg-primary/10 transition-transform group-hover:translate-y-0.5">
            <ArrowRight className="size-4" aria-hidden />
          </span>
          See how it works
        </Link>
      </div>

      <div className="hidden pb-16 sm:block">
        <ProductPreview />
      </div>
    </div>
    </>
  );
}
