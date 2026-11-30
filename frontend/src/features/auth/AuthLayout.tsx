import { Languages, Mic, ShieldCheck, Siren } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { Ambient } from "@/shared/Ambient";
import { Logo } from "@/shared/Layout";
import { Toaster } from "@/shared/Toaster";
import { Waveform } from "@/shared/Waveform";

const POINTS = [
  { icon: Mic, text: "Dictate a discharge in one sentence" },
  { icon: ShieldCheck, text: "Nothing reaches a patient without your approval" },
  { icon: Siren, text: "Warning signs reach you first" },
];

/** Sign-in and sign-up shell: the botanical photograph on one side, a glass form on the other. */
export function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="relative grid min-h-svh lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]">
      <Ambient variant="hero" />

      <aside aria-hidden className="relative m-3 hidden overflow-hidden rounded-[28px] lg:block">
        <img
          src="/images/auth-clinic.webp"
          alt=""
          decoding="async"
          className="absolute inset-0 size-full object-cover object-[55%_60%]"
        />
        {/* Photo: Enio Pereira da Silva on Unsplash (Unsplash License). A soft shade keeps the glass readable. */}
        <div className="absolute inset-0 bg-gradient-to-b from-white/20 via-transparent to-[oklch(0.3_0.03_70/0.4)]" />
        <div className="relative flex h-full flex-col justify-between p-8">
          <div className="flex items-start justify-between gap-4">
            <div className="glass w-fit rounded-full py-1.5 pr-4 pl-2">
              <Logo />
            </div>
            <div className="glass flex items-center gap-2 rounded-full px-3.5 py-2 text-[13px] font-medium">
              <Languages className="size-4 text-primary" />
              <span lang="kn">ಕನ್ನಡ</span> · <span lang="hi">हिंदी</span> · <span lang="ta">தமிழ்</span> · English
            </div>
          </div>

          <div className="glass-strong max-w-[21rem] rounded-3xl p-6">
            <Waveform bars={7} className="h-5 text-primary" />
            <p className="mt-3 font-display text-[28px] leading-[1.08] font-medium tracking-tight">
              Speak once. <span className="text-gradient italic">They understand.</span>
            </p>
            <ul className="mt-4 flex flex-col gap-2 text-[13.5px] text-foreground/80">
              {POINTS.map(({ icon: Icon, text }) => (
                <li key={text} className="flex items-start gap-2">
                  <Icon className="mt-0.5 size-4 shrink-0 text-primary" /> {text}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </aside>

      <main className="flex flex-col px-5 py-6 sm:px-10">
        <div className="flex items-center justify-between lg:justify-end">
          <div className="lg:hidden">
            <Logo />
          </div>
          <Link to="/" className="text-[14px] font-medium text-foreground/70 hover:text-foreground">
            ← Back<span className="hidden min-[400px]:inline"> to CareVoice</span>
          </Link>
        </div>
        <div className="flex flex-1 items-center justify-center py-10">
          <div className="w-full max-w-[26rem]">{children}</div>
        </div>
        <p className="text-center text-[12.5px] text-muted-foreground">
          Demo sign-in: no real accounts. Names stay in this browser; passwords and codes are never stored or sent.
        </p>
      </main>
      <Toaster />
    </div>
  );
}

/** "I am a: Doctor | Patient" switch. */
export function RoleSwitch({ role, onChange }: { role: "doctor" | "patient"; onChange: (role: "doctor" | "patient") => void }) {
  return (
    <div role="group" aria-label="I am a" className="grid grid-cols-2 gap-1 rounded-full bg-black/[0.05] p-1">
      {(["doctor", "patient"] as const).map((r) => (
        <button
          key={r}
          type="button"
          aria-pressed={role === r}
          onClick={() => onChange(r)}
          className={
            role === r
              ? "rounded-full bg-white py-2 text-[14.5px] font-semibold shadow-[0_1px_2px_rgb(0_0_0/0.1),0_0_0_1px_rgb(0_0_0/0.04)]"
              : "rounded-full py-2 text-[14.5px] font-medium text-foreground/65 hover:text-foreground"
          }
        >
          {r === "doctor" ? "Doctor" : "Patient or carer"}
        </button>
      ))}
    </div>
  );
}

/** A field's label, with an optional hint or link beside it (outside the label, so it is not
 *  read as part of the field's name). */
export function FieldLabel({ htmlFor, children, hint }: { htmlFor: string; children: ReactNode; hint?: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <label htmlFor={htmlFor} className="text-[14px] font-medium">
        {children}
      </label>
      {hint && <span className="text-[13px] text-muted-foreground">{hint}</span>}
    </div>
  );
}
