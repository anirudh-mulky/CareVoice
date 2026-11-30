import { ArrowRight, Eye, EyeOff, Loader2, Sparkles } from "lucide-react";
import { type FormEvent, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { toEmail } from "@/shared/dictation";
import { WithMic } from "@/shared/FieldMic";
import { toast } from "@/shared/toast";
import { Button } from "@/shared/ui/button";
import { AuthLayout, FieldLabel, RoleSwitch } from "./AuthLayout";
import { PhoneCode } from "./PhoneCode";
import { nameFromEmail, type Role, signIn } from "./session";
import { authInput } from "./styles";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function home(role: Role) {
  return role === "doctor" ? "/doctor" : "/patient";
}

/** Mock sign-in: doctors with email and password, patients with phone and a one-time code. */
export function LoginPage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const role: Role = params.get("role") === "patient" ? "patient" : "doctor";
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const finish = (r: Role, name: string, message: string) => {
    signIn(r, name);
    toast(message, "success", { nextScreen: true });
    navigate(home(r));
  };

  const doctorSignIn = (e: FormEvent) => {
    e.preventDefault();
    if (!EMAIL.test(email)) return setError("Enter your work email.");
    if (password.length < 6) return setError("Enter your password (at least 6 characters).");
    setError(null);
    setBusy(true);
    const name = nameFromEmail(email);
    setTimeout(() => finish("doctor", name ? `Dr. ${name}` : "Doctor", `Welcome back${name ? `, Dr. ${name}` : ""}.`), 400);
  };

  return (
    <AuthLayout>
      <div className="glass-strong rounded-[28px] p-7 sm:p-8">
        <h1 className="font-display text-[34px] leading-tight font-medium tracking-tight">Welcome back</h1>
        <p className="mt-1 text-[15px] text-muted-foreground">
          {role === "doctor" ? "Sign in to your ward." : "See your care card and talk to your care team."}
        </p>

        <div className="mt-6">
          <RoleSwitch role={role} onChange={(r) => { setError(null); setParams({ role: r }, { replace: true }); }} />
        </div>

        <div className="mt-6">
          {role === "doctor" ? (
            <form onSubmit={doctorSignIn} className="flex flex-col gap-4" noValidate>
              <div className="flex flex-col gap-1.5">
                <FieldLabel htmlFor="email">Work email</FieldLabel>
                <WithMic
                  label="Speak your work email"
                  parse={toEmail}
                  hint='Say it like "priya at hospital dot in".'
                  onValue={setEmail}
                >
                  <input
                    id="email"
                    type="email"
                    autoComplete="email"
                    placeholder="priya@hospital.in"
                    className={authInput}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </WithMic>
              </div>
              <div className="flex flex-col gap-1.5">
                <FieldLabel
                  htmlFor="password"
                  hint={
                    <button type="button" className="underline underline-offset-4" onClick={() => toast("Demo: password reset is not part of this build.", "info")}>
                      Forgot password?
                    </button>
                  }
                >
                  Password
                </FieldLabel>
                <div className="relative">
                  <input
                    id="password"
                    type={show ? "text" : "password"}
                    autoComplete="current-password"
                    className={`${authInput} pr-11`}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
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
              </div>
              {error && (
                <p role="alert" className="text-[14px] text-red-700">
                  {error}
                </p>
              )}
              <Button type="submit" size="lg" className="min-h-12 rounded-full text-[15px]" disabled={busy}>
                {busy ? <Loader2 className="animate-spin" aria-hidden /> : null} Sign in <ArrowRight aria-hidden />
              </Button>
            </form>
          ) : (
            <>
              <PhoneCode submitLabel="Sign in" onVerified={() => finish("patient", "", "You're signed in.")} />
              <p className="mt-4 rounded-2xl bg-accent/70 px-4 py-3 text-[14px] text-accent-foreground">
                Got a link from the hospital on WhatsApp or SMS? Just open it: no sign-in needed.
              </p>
            </>
          )}
        </div>

        <div className="my-6 flex items-center gap-3 text-[13px] text-muted-foreground">
          <span className="h-px flex-1 bg-black/10" /> or <span className="h-px flex-1 bg-black/10" />
        </div>
        <Button
          variant="outline"
          size="lg"
          className="min-h-12 w-full rounded-full text-[15px]"
          onClick={() =>
            role === "doctor"
              ? finish("doctor", "Dr. Priya", "Signed in as the demo doctor.")
              : finish("patient", "", "Pick a demo patient to open their link.")
          }
        >
          <Sparkles aria-hidden /> Continue as demo {role === "doctor" ? "doctor" : "patient"}
        </Button>

        <p className="mt-6 text-center text-[14.5px] text-muted-foreground">
          New to CareVoice?{" "}
          <Link to={`/signup?role=${role}`} className="font-semibold text-primary underline-offset-4 hover:underline">
            Create an account
          </Link>
        </p>
      </div>
    </AuthLayout>
  );
}
