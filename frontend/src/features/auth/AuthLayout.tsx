import {
  AlertTriangle,
  ArrowLeft,
  Check,
  HeartHandshake,
  type LucideIcon,
  Stethoscope,
} from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { Logo } from "@/shared/Layout";
import { cn } from "@/shared/lib/utils";
import { Toaster } from "@/shared/Toaster";
import { VoiceStory } from "@/shared/VoiceStory";

/**
 * Sign-in and sign-up shell: a warm illustrated panel on the left (the doctor's sentence turning
 * into the patient's spoken card) and a calm form on the right.
 */
export function AuthLayout({
  children,
  footer,
}: {
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <div className="grid min-h-svh bg-[oklch(0.985_0.006_85)] lg:grid-cols-[minmax(0,1.08fr)_minmax(0,1fr)]">
      <VoiceStory className="m-3 hidden lg:sticky lg:top-3 lg:block lg:h-[calc(100svh-1.5rem)] lg:self-start" />

      <main className="flex min-w-0 flex-col px-5 py-5 sm:px-10 lg:px-14 xl:px-20">
        <header className="flex items-center justify-between">
          <Logo />
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 text-[14px] font-medium text-muted-foreground transition-colors hover:text-foreground"
          >
            <ArrowLeft className="size-4" aria-hidden /> Home
          </Link>
        </header>

        <div className="flex flex-1 items-center justify-center py-10">
          <div className="w-full max-w-[26rem]">{children}</div>
        </div>

        {footer && (
          <div className="text-center text-[14px] text-muted-foreground">
            {footer}
          </div>
        )}
        <p className="mx-auto mt-3 max-w-[26rem] text-center text-[12px] leading-relaxed text-muted-foreground/80">
          Staff passwords are kept only as a secure hash, never in this browser.
          Patient mobile sign-in is a demo: patients open the link their
          hospital sends.
        </p>
      </main>
      <Toaster />
    </div>
  );
}

/* ---- Form pieces --------------------------------------------------------------------------- */

/** The page heading and its one-line subtitle. */
export function AuthHeading({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <div>
      <h1 className="font-display text-[42px] leading-none font-medium tracking-tight sm:text-[48px]">
        {title}
      </h1>
      <p className="mt-3 text-[16px] text-muted-foreground">{children}</p>
    </div>
  );
}

type Role = "doctor" | "patient";
const ROLES: Record<Role, { label: string; icon: LucideIcon }> = {
  doctor: { label: "Hospital staff", icon: Stethoscope },
  patient: { label: "Patient or carer", icon: HeartHandshake },
};

/** "Who's signing in": two cards, one per role. `details` says how each signs in. */
export function RoleSwitch({
  role,
  onChange,
  details = { doctor: "Email or employee ID", patient: "Mobile and code" },
}: {
  role: Role;
  onChange: (role: Role) => void;
  details?: Record<Role, string>;
}) {
  return (
    <div role="group" aria-label="I am a" className="grid grid-cols-2 gap-3">
      {(["doctor", "patient"] as const).map((r) => {
        const { label, icon: Icon } = ROLES[r];
        const on = role === r;
        return (
          <button
            key={r}
            type="button"
            aria-pressed={on}
            aria-label={label}
            aria-describedby={`role-${r}-detail`}
            onClick={() => onChange(r)}
            className={cn(
              "relative rounded-2xl p-4 text-left transition-all focus-visible:ring-4 focus-visible:ring-primary/20 focus-visible:outline-none",
              on
                ? "bg-accent ring-2 ring-primary"
                : "bg-white ring-1 ring-black/[0.09] hover:-translate-y-px hover:ring-black/20 hover:shadow-[0_10px_24px_-14px_rgb(41_37_30/0.3)]",
            )}
          >
            <span
              className={cn(
                "flex size-10 items-center justify-center rounded-xl transition-colors",
                on
                  ? "bg-primary text-primary-foreground"
                  : "bg-secondary text-foreground/70",
              )}
            >
              <Icon className="size-5" aria-hidden />
            </span>
            <span
              aria-hidden
              className={cn(
                "absolute top-4 right-4 flex size-5 items-center justify-center rounded-full transition-colors",
                on
                  ? "bg-primary text-primary-foreground"
                  : "ring-1 ring-black/15",
              )}
            >
              {on && <Check className="size-3" strokeWidth={3} />}
            </span>
            <span className="mt-3 block text-[15px] font-semibold">
              {label}
            </span>
            <span
              id={`role-${r}-detail`}
              className="block text-[13px] text-muted-foreground"
            >
              {details[r]}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/** A field's label, with an optional hint or link beside it (outside the label, so it is not
 *  read as part of the field's name). */
export function FieldLabel({
  htmlFor,
  children,
  hint,
}: {
  htmlFor: string;
  children: ReactNode;
  hint?: ReactNode;
}) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <label htmlFor={htmlFor} className="text-[13.5px] font-medium">
        {children}
      </label>
      {hint && (
        <span className="text-[13px] text-muted-foreground">{hint}</span>
      )}
    </div>
  );
}

/** A form error. */
export function FormError({ children }: { children: ReactNode }) {
  return (
    <p
      role="alert"
      className="flex items-start gap-2 rounded-xl bg-red-50 px-3.5 py-2.5 text-[14px] text-red-800 ring-1 ring-red-100"
    >
      <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
      {children}
    </p>
  );
}
