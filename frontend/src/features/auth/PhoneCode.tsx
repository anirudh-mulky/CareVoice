import { ArrowRight, Loader2 } from "lucide-react";
import { type FormEvent, useState } from "react";
import { toDigits } from "@/shared/dictation";
import { WithMic } from "@/shared/FieldMic";
import { Button } from "@/shared/ui/button";
import { FieldLabel } from "./AuthLayout";
import { authInput } from "./styles";

const MOBILE = /^[6-9]\d{9}$/;

/**
 * Patients sign in with their mobile number and a one-time code (mock: no SMS is sent and any
 * six digits are accepted). Calls onVerified with the number once the code is entered.
 */
export function PhoneCode({ onVerified, submitLabel }: { onVerified: (phone: string) => void; submitLabel: string }) {
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [step, setStep] = useState<"phone" | "code">("phone");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const sendCode = (e: FormEvent) => {
    e.preventDefault();
    if (!MOBILE.test(phone)) {
      setError("Enter a 10-digit Indian mobile number.");
      return;
    }
    setError(null);
    setStep("code");
  };

  const verify = (e: FormEvent) => {
    e.preventDefault();
    if (!/^\d{6}$/.test(code)) {
      setError("Enter the 6-digit code.");
      return;
    }
    setError(null);
    setBusy(true);
    setTimeout(() => onVerified(phone), 400); // feels like a check; nothing is sent
  };

  if (step === "phone") {
    return (
      <form onSubmit={sendCode} className="flex flex-col gap-4" noValidate>
        <div className="flex flex-col gap-1.5">
          <FieldLabel htmlFor="phone">Mobile number</FieldLabel>
          <div className="flex gap-2">
            <span className="flex h-11 items-center rounded-xl border border-black/10 bg-white/70 px-3 text-[15px] text-muted-foreground">
              +91
            </span>
            <WithMic
              className="flex-1"
              label="Speak your mobile number"
              parse={(spoken) => toDigits(spoken)?.replace(/^(91|0)(?=\d{10}$)/, "").slice(0, 10) ?? null}
              hint="Say the 10 digits of your mobile number."
              onValue={setPhone}
            >
              <input
                id="phone"
                inputMode="numeric"
                autoComplete="tel-national"
                placeholder="98450 12345"
                className={authInput}
                value={phone}
                aria-invalid={error ? true : undefined}
                onChange={(e) => setPhone(e.target.value.replace(/\D/g, "").slice(0, 10))}
              />
            </WithMic>
          </div>
        </div>
        {error && (
          <p role="alert" className="text-[14px] text-red-700">
            {error}
          </p>
        )}
        <Button type="submit" size="lg" className="min-h-12 rounded-full text-[15px]">
          Send code <ArrowRight aria-hidden />
        </Button>
      </form>
    );
  }

  return (
    <form onSubmit={verify} className="flex flex-col gap-4" noValidate>
      <div className="flex flex-col gap-1.5">
        <FieldLabel
          htmlFor="code"
          hint={
            <button type="button" className="underline underline-offset-4" onClick={() => { setStep("phone"); setCode(""); }}>
              Change number
            </button>
          }
        >
          Code sent to +91 {phone.slice(0, 5)} {phone.slice(5)}
        </FieldLabel>
        <WithMic
          label="Speak the 6-digit code"
          parse={(spoken) => toDigits(spoken)?.slice(0, 6) ?? null}
          hint="Say the 6 digits of the code."
          onValue={setCode}
        >
          <input
            id="code"
            inputMode="numeric"
            autoComplete="one-time-code"
            placeholder="••••••"
            className={`${authInput} text-center font-mono text-2xl tracking-[0.5em]`}
            value={code}
            aria-invalid={error ? true : undefined}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
          />
        </WithMic>
        <p className="text-[13px] text-muted-foreground">Demo: no SMS is sent. Any 6 digits work.</p>
      </div>
      {error && (
        <p role="alert" className="text-[14px] text-red-700">
          {error}
        </p>
      )}
      <Button type="submit" size="lg" className="min-h-12 rounded-full text-[15px]" disabled={busy}>
        {busy && <Loader2 className="animate-spin" aria-hidden />} {submitLabel}
      </Button>
    </form>
  );
}
