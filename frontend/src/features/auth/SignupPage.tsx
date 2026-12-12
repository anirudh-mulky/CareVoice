import { useQueryClient } from "@tanstack/react-query";
import { ArrowRight, Check, Eye, EyeOff, Loader2 } from "lucide-react";
import { type FormEvent, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { LANG_CODES, LANGUAGES, type Lang } from "@/shared/languages";
import { cn } from "@/shared/lib/utils";
import { ApiError } from "@/shared/api/client";
import { ME_KEY, staffSignup, useAuthOptions } from "@/shared/auth";
import { toast } from "@/shared/toast";
import { Button } from "@/shared/ui/button";
import {
  AuthHeading,
  AuthLayout,
  FieldLabel,
  FormError,
  RoleSwitch,
} from "./AuthLayout";
import { PhoneCode } from "./PhoneCode";
import { type Role, signIn } from "./session";
import { authInput, authPrimary } from "./styles";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SPECIALTIES = [
  "Ophthalmology",
  "General surgery",
  "Obstetrics and gynaecology",
  "Orthopaedics",
  "Other",
];

/** 0-3: length, a number, a mixed case or symbol. Shown as a bar; only length is required. */
function strength(password: string): number {
  if (password.length < 8) return password ? 1 : 0;
  return (
    1 +
    Number(/\d/.test(password)) +
    Number(
      (/[A-Z]/.test(password) && /[a-z]/.test(password)) ||
        /[^\w]/.test(password),
    )
  );
}

function withTitle(name: string): string {
  const clean = name.trim();
  return /^dr\.?\s/i.test(clean)
    ? clean.replace(/^dr\.?\s*/i, "Dr. ")
    : `Dr. ${clean}`;
}

function DoctorSignup() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [form, setForm] = useState({
    name: "",
    hospital: "",
    specialty: SPECIALTIES[0]!,
    email: "",
    password: "",
  });
  const [agree, setAgree] = useState(false);
  const [show, setShow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (key: keyof typeof form, value: string) =>
    setForm((f) => ({ ...f, [key]: value }));
  const level = strength(form.password);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) return setError("Enter your full name.");
    if (!form.hospital.trim()) return setError("Enter your hospital.");
    if (!EMAIL.test(form.email)) return setError("Enter your work email.");
    if (form.password.length < 8)
      return setError("Use at least 8 characters for your password.");
    if (!agree) return setError("Please confirm you will use demo data only.");
    setError(null);
    setBusy(true);
    const name = withTitle(form.name);
    staffSignup(name, form.email.trim(), form.password)
      .then((me) => {
        queryClient.setQueryData(ME_KEY, me);
        toast(`Account created. Welcome, ${me.name}.`, "success", {
          nextScreen: true,
        });
        navigate("/doctor");
      })
      .catch((err: unknown) => {
        setError(
          err instanceof ApiError
            ? err.message
            : "Could not create the account. Check your connection.",
        );
        setBusy(false);
      });
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
      <div className="flex flex-col gap-1.5">
        <FieldLabel htmlFor="name">Full name</FieldLabel>
        <input
          id="name"
          autoComplete="name"
          placeholder="Enter your full name"
          className={authInput}
          value={form.name}
          onChange={(e) => set("name", e.target.value)}
        />
      </div>
      <div className="grid gap-4">
        <div className="flex flex-col gap-1.5">
          <FieldLabel htmlFor="hospital">Hospital</FieldLabel>
          <input
            id="hospital"
            autoComplete="organization"
            placeholder="Enter your hospital"
            className={authInput}
            value={form.hospital}
            onChange={(e) => set("hospital", e.target.value)}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <FieldLabel htmlFor="specialty">Specialty</FieldLabel>
          <select
            id="specialty"
            className={`${authInput} appearance-none bg-[url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='16' height='16' fill='none' stroke='%23736b60' stroke-width='2' stroke-linecap='round' stroke-linejoin='round' viewBox='0 0 24 24'><path d='m6 9 6 6 6-6'/></svg>")] bg-[position:right_0.85rem_center] bg-no-repeat pr-9`}
            value={form.specialty}
            onChange={(e) => set("specialty", e.target.value)}
          >
            {SPECIALTIES.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </div>
      </div>
      <div className="flex flex-col gap-1.5">
        <FieldLabel htmlFor="email">Work email</FieldLabel>
        <input
          id="email"
          type="email"
          autoComplete="email"
          placeholder="Enter your work email"
          className={authInput}
          value={form.email}
          onChange={(e) => set("email", e.target.value)}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <FieldLabel htmlFor="password" hint="At least 8 characters">
          Password
        </FieldLabel>
        <div className="relative">
          <input
            id="password"
            type={show ? "text" : "password"}
            autoComplete="new-password"
            placeholder="Create a password"
            className={`${authInput} pr-10`}
            value={form.password}
            onChange={(e) => set("password", e.target.value)}
          />
          <button
            type="button"
            aria-label={show ? "Hide password" : "Show password"}
            onClick={() => setShow((s) => !s)}
            className="absolute top-1/2 right-1.5 -translate-y-1/2 rounded-md p-1.5 text-muted-foreground hover:text-foreground"
          >
            {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
          </button>
        </div>
        <div className="mt-1.5 flex items-center gap-3" aria-hidden>
          <div className="grid flex-1 grid-cols-3 gap-1.5">
            {[1, 2, 3].map((i) => (
              <span
                key={i}
                className={cn(
                  "h-1 rounded-full bg-black/10 transition-colors",
                  level >= i &&
                    (level === 1
                      ? "bg-amber-400"
                      : level === 2
                        ? "bg-lime-500"
                        : "bg-emerald-600"),
                )}
              />
            ))}
          </div>
          <span className="w-12 text-right text-[12px] font-medium text-muted-foreground">
            {["", "Weak", "Good", "Strong"][level]}
          </span>
        </div>
      </div>
      <label className="flex cursor-pointer items-start gap-2.5 text-[14px] text-muted-foreground">
        <input
          type="checkbox"
          checked={agree}
          onChange={(e) => setAgree(e.target.checked)}
          className="mt-0.5 size-4 accent-[var(--primary)]"
        />
        I understand this is a demo and I will not enter real patient data.
      </label>
      {error && <FormError>{error}</FormError>}
      <Button type="submit" className={`${authPrimary} mt-1`} disabled={busy}>
        {busy && <Loader2 className="animate-spin" aria-hidden />} Create
        account <ArrowRight aria-hidden />
      </Button>
    </form>
  );
}

function PatientSignup() {
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [lang, setLang] = useState<Lang>("kn");
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (ready) {
    return (
      <>
        <Steps step={2} label="Verify your mobile" />
        <PhoneCode
          submitLabel="Create account"
          onVerified={() => {
            signIn("patient", name, lang);
            toast(
              `Welcome, ${name.trim()}. Your hospital will send your care card here.`,
              "success",
              { nextScreen: true },
            );
            navigate("/patient");
          }}
        />
      </>
    );
  }

  return (
    <>
      <Steps step={1} label="About you" />
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim()) return setError("Enter your name.");
          setError(null);
          setReady(true);
        }}
        className="flex flex-col gap-4"
        noValidate
      >
        <div className="flex flex-col gap-1.5">
          <FieldLabel htmlFor="pname">Your name</FieldLabel>
          <input
            id="pname"
            autoComplete="name"
            placeholder="Enter your name"
            className={authInput}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2">
            <p id="lang-label" className="text-[13.5px] font-medium">
              Language for your care card
            </p>
          </div>
          <div
            role="group"
            aria-labelledby="lang-label"
            className="grid grid-cols-2 gap-2"
          >
            {LANG_CODES.map((code) => (
              <button
                key={code}
                type="button"
                lang={code}
                aria-pressed={lang === code}
                onClick={() => setLang(code)}
                className={cn(
                  "relative flex h-12 items-center justify-center gap-2 rounded-xl border text-[15.5px] font-medium transition-all",
                  lang === code
                    ? "border-primary bg-accent text-accent-foreground ring-1 ring-primary"
                    : "border-black/[0.09] bg-white hover:-translate-y-px hover:border-black/20",
                )}
              >
                {lang === code && (
                  <span className="absolute top-1.5 right-1.5 flex size-4 items-center justify-center rounded-full bg-primary text-primary-foreground">
                    <Check className="size-3" aria-hidden />
                  </span>
                )}
                {LANGUAGES[code].label}
              </button>
            ))}
          </div>
        </div>
        {error && <FormError>{error}</FormError>}
        <Button type="submit" className={`${authPrimary} mt-1`}>
          Continue <ArrowRight aria-hidden />
        </Button>
      </form>
    </>
  );
}

/** "Step 1 of 2" with two bars. */
function Steps({ step, label }: { step: 1 | 2; label: string }) {
  return (
    <div className="mb-4">
      <div className="flex items-baseline justify-between text-[12.5px]">
        <span className="font-semibold text-foreground/85">{label}</span>
        <span className="text-muted-foreground">Step {step} of 2</span>
      </div>
      <div className="mt-2 grid grid-cols-2 gap-1.5" aria-hidden>
        <span className="h-1 rounded-full bg-primary" />
        <span
          className={cn(
            "h-1 rounded-full transition-colors",
            step === 2 ? "bg-primary" : "bg-black/10",
          )}
        />
      </div>
    </div>
  );
}

/** Mock sign-up for doctors (work details) and patients (name, language, phone code). */
export function SignupPage() {
  const [params, setParams] = useSearchParams();
  const role: Role = params.get("role") === "patient" ? "patient" : "doctor";
  const options = useAuthOptions();
  if (options.data?.signup !== true)
    return (
      <AuthLayout
        footer={
          <Link
            to={`/login?role=${role}`}
            className="font-semibold text-primary underline-offset-4 hover:underline"
          >
            Back to sign in
          </Link>
        }
      >
        {options.isPending ? (
          <p className="text-[15px] text-muted-foreground">Loading…</p>
        ) : (
          <AuthHeading title="Ask your hospital admin for an account">
            Accounts on this server are set up by the hospital. Patients get
            their link from the hospital by WhatsApp or SMS: no account needed.
          </AuthHeading>
        )}
      </AuthLayout>
    );
  return (
    <AuthLayout
      footer={
        <>
          Already have an account?{" "}
          <Link
            to={`/login?role=${role}`}
            className="font-semibold text-primary underline-offset-4 hover:underline"
          >
            Sign in
          </Link>
        </>
      }
    >
      <AuthHeading title="Create your account">
        Who are you signing up as?
      </AuthHeading>
      <div className="mt-8">
        <RoleSwitch
          role={role}
          onChange={(r) => setParams({ role: r }, { replace: true })}
          details={{
            doctor: "Discharge by voice",
            patient: "Hear care in your language",
          }}
        />
      </div>
      <div key={role} className="animate-rise mt-7">
        <p className="mb-5 text-[14.5px] leading-relaxed text-muted-foreground">
          {role === "doctor"
            ? "Set up your ward in a minute. Your first discharge can go out today."
            : "Tell us your name and language. Your hospital will send your care card here."}
        </p>
        {role === "doctor" ? <DoctorSignup /> : <PatientSignup />}
      </div>
    </AuthLayout>
  );
}
