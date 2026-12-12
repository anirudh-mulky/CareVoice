import {
  ArrowRight,
  Eye,
  EyeOff,
  Loader2,
  MessageCircle,
  Sparkles,
} from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { ApiError } from "@/shared/api/client";
import { demoLogin, ME_KEY, staffLogin, useAuthOptions } from "@/shared/auth";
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
import { TryAs } from "./TryAs";
import { type Role, signIn } from "./session";
import { authInput, authPrimary, authSoft } from "./styles";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const EMPLOYEE_ID = /^[A-Za-z]{2}-[A-Za-z]{2,4}-\d{4}$/;

function home(role: Role) {
  return role === "doctor" ? "/doctor" : "/patient";
}

/** Doctors sign in for real (email and password, or the demo doctor while the demo is on).
 *  Patients use the link their hospital sends; the phone-code screen opens the demo picker. */
export function LoginPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [params, setParams] = useSearchParams();
  const role: Role = params.get("role") === "patient" ? "patient" : "doctor";
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // What this server allows. Until it answers, show neither: a closed deploy never flashes them.
  const options = useAuthOptions().data;
  const canDemo = options?.demo_login === true;
  const canSignUp = options?.signup === true;

  const finish = (r: Role, name: string, message: string) => {
    signIn(r, name);
    toast(message, "success", { nextScreen: true });
    navigate(home(r));
  };

  const next = params.get("next");
  const doctorHome = next && next.startsWith("/doctor") ? next : "/doctor";

  const staffSignedIn = (me: { name: string }, message: string) => {
    queryClient.setQueryData(ME_KEY, me);
    toast(message, "success", { nextScreen: true });
    navigate(doctorHome);
  };

  const doctorSignIn = async (e: FormEvent) => {
    e.preventDefault();
    if (!EMAIL.test(email.trim()) && !EMPLOYEE_ID.test(email.trim()))
      return setError(
        "Enter your work email or employee ID, like VH-JYN-1042.",
      );
    if (!password) return setError("Enter your password.");
    setError(null);
    setBusy(true);
    try {
      const me = await staffLogin(email.trim(), password);
      staffSignedIn(me, `Welcome back, ${me.name}.`);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Could not sign in. Check your connection.",
      );
      setBusy(false);
    }
  };

  const demo = () =>
    finish("patient", "", "Pick a demo patient to open their link.");

  const tryAs = async (person: { key: string; name: string }) => {
    try {
      staffSignedIn(
        await demoLogin("doctor", person.key),
        `Signed in as ${person.name}.`,
      );
    } catch {
      setError("That person is not available on this server.");
    }
  };

  return (
    <AuthLayout
      footer={
        canSignUp ? (
          <>
            New to CareVoice?{" "}
            <Link
              to={`/signup?role=${role}`}
              className="font-semibold text-primary underline-offset-4 hover:underline"
            >
              Create an account
            </Link>
          </>
        ) : (
          <>New staff? Open the invite link your hospital sent you.</>
        )
      }
    >
      <AuthHeading title="Welcome back">
        Who&apos;s signing in today?
      </AuthHeading>

      <div className="mt-8">
        <RoleSwitch
          role={role}
          onChange={(r) => {
            setError(null);
            setParams({ role: r }, { replace: true });
          }}
        />
      </div>

      <div key={role} className="animate-rise mt-7">
        <p className="mb-5 text-[14.5px] leading-relaxed text-muted-foreground">
          {role === "doctor"
            ? "Sign in with the account your hospital set up for you."
            : "Use the mobile number you gave the hospital. We'll text you a code."}
        </p>
        {role === "doctor" ? (
          <form
            onSubmit={doctorSignIn}
            className="flex flex-col gap-4"
            noValidate
          >
            <div className="flex flex-col gap-1.5">
              <FieldLabel htmlFor="email">Work email or employee ID</FieldLabel>
              <input
                id="email"
                type="text"
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                placeholder="you@hospital.in or VH-JYN-1042"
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
                    onClick={() =>
                      toast(
                        "Ask your hospital admin to send you a new invite link.",
                        "info",
                      )
                    }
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
                  {show ? (
                    <EyeOff className="size-4" />
                  ) : (
                    <Eye className="size-4" />
                  )}
                </button>
              </div>
            </div>
            {error && <FormError>{error}</FormError>}
            <Button
              type="submit"
              className={`${authPrimary} mt-2`}
              disabled={busy}
            >
              {busy ? <Loader2 className="animate-spin" aria-hidden /> : null}{" "}
              Sign in <ArrowRight aria-hidden />
            </Button>
          </form>
        ) : (
          <PhoneCode
            submitLabel="Sign in"
            onVerified={() => finish("patient", "", "You're signed in.")}
          />
        )}

        {canDemo && role === "patient" && (
          <button type="button" className={`${authSoft} mt-3`} onClick={demo}>
            <Sparkles className="size-4 text-primary" aria-hidden />
            Continue as demo patient
            <span className="hidden font-normal text-muted-foreground min-[420px]:inline">
              · no account needed
            </span>
          </button>
        )}
        {canDemo && role === "doctor" && <TryAs onPick={tryAs} />}

        {role === "patient" && (
          <p className="mt-5 flex items-start gap-3 rounded-2xl bg-accent/70 px-4 py-3.5 text-[14px] text-accent-foreground">
            <MessageCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>
              Got a link from the hospital on WhatsApp or SMS? Just open it: no
              sign-in needed.
            </span>
          </p>
        )}
      </div>
    </AuthLayout>
  );
}
