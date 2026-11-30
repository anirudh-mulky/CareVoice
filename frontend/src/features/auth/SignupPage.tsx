import { ArrowRight, Check, Eye, EyeOff, Loader2 } from "lucide-react";
import { type FormEvent, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { LANG_CODES, LANGUAGES, type Lang } from "@/shared/languages";
import { cn } from "@/shared/lib/utils";
import { LANGUAGE_NAMES, matchOption, toEmail } from "@/shared/dictation";
import { FieldMic, WithMic } from "@/shared/FieldMic";
import { toast } from "@/shared/toast";
import { Button } from "@/shared/ui/button";
import { AuthLayout, FieldLabel, RoleSwitch } from "./AuthLayout";
import { PhoneCode } from "./PhoneCode";
import { type Role, signIn } from "./session";
import { authInput } from "./styles";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SPECIALTIES = ["Ophthalmology", "General surgery", "Obstetrics and gynaecology", "Orthopaedics", "Other"];
/** Other ways a doctor may say each specialty. */
const SPECIALTY_WORDS: Record<string, string[]> = {
  Ophthalmology: ["eye", "eyes", "eye surgeon"],
  "Obstetrics and gynaecology": ["obstetrics", "gynaecology", "gynecology", "obs and gynae", "ob gyn"],
  Orthopaedics: ["orthopedics", "ortho", "bones"],
};
const SPECIALTY_OPTIONS = SPECIALTIES.map((s) => ({ value: s, labels: [s, ...(SPECIALTY_WORDS[s] ?? [])] }));
const LANGUAGE_OPTIONS = LANG_CODES.map((code) => ({ value: code, labels: [LANGUAGES[code].label, ...LANGUAGE_NAMES[code]] }));

/** 0-3: length, a number, a mixed case or symbol. Shown as a bar; only length is required. */
function strength(password: string): number {
  if (password.length < 8) return password ? 1 : 0;
  return 1 + Number(/\d/.test(password)) + Number(/[A-Z]/.test(password) && /[a-z]/.test(password) || /[^\w]/.test(password));
}

function withTitle(name: string): string {
  const clean = name.trim();
  return /^dr\.?\s/i.test(clean) ? clean.replace(/^dr\.?\s*/i, "Dr. ") : `Dr. ${clean}`;
}

function DoctorSignup() {
  const navigate = useNavigate();
  const [form, setForm] = useState({ name: "", hospital: "", specialty: SPECIALTIES[0]!, email: "", password: "" });
  const [agree, setAgree] = useState(false);
  const [show, setShow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (key: keyof typeof form, value: string) => setForm((f) => ({ ...f, [key]: value }));
  const level = strength(form.password);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) return setError("Enter your full name.");
    if (!form.hospital.trim()) return setError("Enter your hospital.");
    if (!EMAIL.test(form.email)) return setError("Enter your work email.");
    if (form.password.length < 8) return setError("Use at least 8 characters for your password.");
    if (!agree) return setError("Please confirm you will use demo data only.");
    setError(null);
    setBusy(true);
    const name = withTitle(form.name);
    setTimeout(() => {
      signIn("doctor", name, `${form.specialty} · ${form.hospital.trim()}`);
      toast(`Account created. Welcome, ${name}.`, "success", { nextScreen: true });
      navigate("/doctor");
    }, 500);
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
      <div className="flex flex-col gap-1.5">
        <FieldLabel htmlFor="name">Full name</FieldLabel>
        <WithMic label="Speak your full name" onValue={(v) => set("name", v)}>
          <input id="name" autoComplete="name" placeholder="Dr. Priya Sharma" className={authInput} value={form.name} onChange={(e) => set("name", e.target.value)} />
        </WithMic>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <FieldLabel htmlFor="hospital">Hospital</FieldLabel>
          <WithMic label="Speak your hospital's name" onValue={(v) => set("hospital", v)}>
            <input id="hospital" autoComplete="organization" placeholder="City Eye Hospital" className={authInput} value={form.hospital} onChange={(e) => set("hospital", e.target.value)} />
          </WithMic>
        </div>
        <div className="flex flex-col gap-1.5">
          <FieldLabel htmlFor="specialty">Specialty</FieldLabel>
          <WithMic
            label="Speak your specialty"
            parse={(spoken) => matchOption(spoken, SPECIALTY_OPTIONS)}
            hint={`Say one of: ${SPECIALTIES.join(", ")}.`}
            onValue={(v) => set("specialty", v)}
          >
            <select id="specialty" className={authInput} value={form.specialty} onChange={(e) => set("specialty", e.target.value)}>
              {SPECIALTIES.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </WithMic>
        </div>
      </div>
      <div className="flex flex-col gap-1.5">
        <FieldLabel htmlFor="email">Work email</FieldLabel>
        <WithMic
          label="Speak your work email"
          parse={toEmail}
          hint='Say it like "priya at hospital dot in".'
          onValue={(v) => set("email", v)}
        >
          <input id="email" type="email" autoComplete="email" placeholder="priya@hospital.in" className={authInput} value={form.email} onChange={(e) => set("email", e.target.value)} />
        </WithMic>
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
            className={`${authInput} pr-11`}
            value={form.password}
            onChange={(e) => set("password", e.target.value)}
          />
          <button
            type="button"
            aria-label={show ? "Hide password" : "Show password"}
            onClick={() => setShow((s) => !s)}
            className="absolute top-1/2 right-2 -translate-y-1/2 rounded-full p-1.5 text-muted-foreground hover:text-foreground"
          >
            {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
          </button>
        </div>
        <div className="mt-1 grid grid-cols-3 gap-1.5" aria-hidden>
          {[1, 2, 3].map((i) => (
            <span
              key={i}
              className={cn(
                "h-1 rounded-full bg-black/10 transition-colors",
                level >= i && (level === 1 ? "bg-amber-400" : level === 2 ? "bg-lime-500" : "bg-emerald-600"),
              )}
            />
          ))}
        </div>
      </div>
      <label className="flex items-start gap-2.5 text-[14px] text-foreground/80">
        <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} className="mt-0.5 size-4 accent-[var(--primary)]" />
        I understand this is a demo and I will not enter real patient data.
      </label>
      {error && (
        <p role="alert" className="text-[14px] text-red-700">
          {error}
        </p>
      )}
      <Button type="submit" size="lg" className="min-h-12 rounded-full text-[15px]" disabled={busy}>
        {busy && <Loader2 className="animate-spin" aria-hidden />} Create account <ArrowRight aria-hidden />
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
      <PhoneCode
        submitLabel="Create account"
        onVerified={() => {
          signIn("patient", name, lang);
          toast(`Welcome, ${name.trim()}. Your hospital will send your care card here.`, "success", { nextScreen: true });
          navigate("/patient");
        }}
      />
    );
  }

  return (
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
        <WithMic label="Speak your name" onValue={setName}>
          <input id="pname" autoComplete="name" placeholder="Ramesh" className={authInput} value={name} onChange={(e) => setName(e.target.value)} />
        </WithMic>
      </div>
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-2">
          <p id="lang-label" className="text-[14px] font-medium">
            Language for your care card
          </p>
          <FieldMic
            size="sm"
            lang={lang}
            label="Say your language"
            parse={(spoken) => matchOption(spoken, LANGUAGE_OPTIONS)}
            hint="Say Kannada, Hindi, Tamil or English."
            onValue={(v) => setLang(v as Lang)}
          />
        </div>
        <div role="group" aria-labelledby="lang-label" className="grid grid-cols-2 gap-2">
          {LANG_CODES.map((code) => (
            <button
              key={code}
              type="button"
              lang={code}
              aria-pressed={lang === code}
              onClick={() => setLang(code)}
              className={cn(
                "flex h-12 items-center justify-center gap-2 rounded-xl border text-[15px] font-medium transition-colors",
                lang === code ? "border-primary bg-accent text-accent-foreground ring-1 ring-primary" : "border-black/10 bg-white/80 hover:bg-white",
              )}
            >
              {lang === code && <Check className="size-4" aria-hidden />} {LANGUAGES[code].label}
            </button>
          ))}
        </div>
      </div>
      {error && (
        <p role="alert" className="text-[14px] text-red-700">
          {error}
        </p>
      )}
      <Button type="submit" size="lg" className="min-h-12 rounded-full text-[15px]">
        Continue <ArrowRight aria-hidden />
      </Button>
    </form>
  );
}

/** Mock sign-up for doctors (work details) and patients (name, language, phone code). */
export function SignupPage() {
  const [params, setParams] = useSearchParams();
  const role: Role = params.get("role") === "patient" ? "patient" : "doctor";
  return (
    <AuthLayout>
      <div className="glass-strong rounded-[28px] p-7 sm:p-8">
        <h1 className="font-display text-[34px] leading-tight font-medium tracking-tight">Create your account</h1>
        <p className="mt-1 text-[15px] text-muted-foreground">
          {role === "doctor"
            ? "Discharge patients by voice and see their reports in English."
            : "Hear your care instructions in your own language."}
        </p>
        <div className="mt-6">
          <RoleSwitch role={role} onChange={(r) => setParams({ role: r }, { replace: true })} />
        </div>
        <div className="mt-6">{role === "doctor" ? <DoctorSignup /> : <PatientSignup />}</div>
        <p className="mt-6 text-center text-[14.5px] text-muted-foreground">
          Already have an account?{" "}
          <Link to={`/login?role=${role}`} className="font-semibold text-primary underline-offset-4 hover:underline">
            Sign in
          </Link>
        </p>
      </div>
    </AuthLayout>
  );
}
