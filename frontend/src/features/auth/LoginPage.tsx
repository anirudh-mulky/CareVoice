import { ArrowRight, Eye, EyeOff, Loader2, MessageCircle, Sparkles } from "lucide-react";
import { type FormEvent, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { toast } from "@/shared/toast";
import { Button } from "@/shared/ui/button";
import { AuthHeading, AuthLayout, FieldLabel, FormError, RoleSwitch } from "./AuthLayout";
import { PhoneCode } from "./PhoneCode";
import { nameFromEmail, type Role, signIn } from "./session";
import { authInput, authPrimary, authSoft } from "./styles";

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

  const demo = () =>
    role === "doctor"
      ? finish("doctor", "Dr. Priya", "Signed in as the demo doctor.")
      : finish("patient", "", "Pick a demo patient to open their link.");

  return (
    <AuthLayout
      footer={
        <>
          New to CareVoice?{" "}
          <Link to={`/signup?role=${role}`} className="font-semibold text-primary underline-offset-4 hover:underline">
            Create an account
          </Link>
        </>
      }
    >
      <AuthHeading title="Welcome back">Who&apos;s signing in today?</AuthHeading>

      <div className="mt-8">
        <RoleSwitch role={role} onChange={(r) => { setError(null); setParams({ role: r }, { replace: true }); }} />
      </div>

      <div key={role} className="animate-rise mt-7">
        <p className="mb-5 text-[14.5px] leading-relaxed text-muted-foreground">
          {role === "doctor"
            ? "Your ward, your discharges, and every report that came in overnight."
            : "Use the mobile number you gave the hospital. We'll text you a code."}
        </p>
        {role === "doctor" ? (
          <form onSubmit={doctorSignIn} className="flex flex-col gap-4" noValidate>
            <div className="flex flex-col gap-1.5">
              <FieldLabel htmlFor="email">Work email</FieldLabel>
              <input
                id="email"
                type="email"
                autoComplete="email"
                placeholder="priya@hospital.in"
                className={authInput}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <FieldLabel
                htmlFor="password"
                hint={
                  <button
                    type="button"
                    className="font-medium text-primary underline-offset-4 hover:underline"
                    onClick={() => toast("Demo: password reset is not part of this build.", "info")}
                  >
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
                  placeholder="Your password"
                  className={`${authInput} pr-12`}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
                <button
                  type="button"
                  aria-label={show ? "Hide password" : "Show password"}
                  onClick={() => setShow((s) => !s)}
                  className="absolute top-1/2 right-2 -translate-y-1/2 rounded-lg p-2 text-muted-foreground hover:bg-black/[0.04] hover:text-foreground"
                >
                  {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
              </div>
            </div>
            {error && <FormError>{error}</FormError>}
            <Button type="submit" className={`${authPrimary} mt-2`} disabled={busy}>
              {busy ? <Loader2 className="animate-spin" aria-hidden /> : null} Sign in <ArrowRight aria-hidden />
            </Button>
          </form>
        ) : (
          <PhoneCode submitLabel="Sign in" onVerified={() => finish("patient", "", "You're signed in.")} />
        )}

        <button type="button" className={`${authSoft} mt-3`} onClick={demo}>
          <Sparkles className="size-4 text-primary" aria-hidden />
          Continue as demo {role === "doctor" ? "doctor" : "patient"}
          <span className="hidden font-normal text-muted-foreground min-[420px]:inline">· no account needed</span>
        </button>

        {role === "patient" && (
          <p className="mt-5 flex items-start gap-3 rounded-2xl bg-accent/70 px-4 py-3.5 text-[14px] text-accent-foreground">
            <MessageCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>Got a link from the hospital on WhatsApp or SMS? Just open it: no sign-in needed.</span>
          </p>
        )}
      </div>
    </AuthLayout>
  );
}
