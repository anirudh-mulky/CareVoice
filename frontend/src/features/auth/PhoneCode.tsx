import { ArrowRight, Loader2 } from "lucide-react";
import { type FormEvent, useState } from "react";
import { cn } from "@/shared/lib/utils";
import { Button } from "@/shared/ui/button";
import { FieldLabel, FormError } from "./AuthLayout";
import { authInput, authPrimary } from "./styles";

const MOBILE = /^[6-9]\d{9}$/;

/**
 * Patients sign in with their mobile number and a one-time code (mock: no SMS is sent and any
 * six digits are accepted). Calls onVerified with the number once the code is entered.
 */
export function PhoneCode({
  onVerified,
  submitLabel,
}: {
  onVerified: (phone: string) => void;
  submitLabel: string;
}) {
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [step, setStep] = useState<"phone" | "code">("phone");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [focused, setFocused] = useState(false);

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
          <div className="relative">
            <span className="pointer-events-none absolute inset-y-0 left-0 flex items-center gap-2 pl-4 text-[15px] font-medium text-foreground/70">
              +91
              <span className="h-5 w-px bg-black/10" />
            </span>
            <input
              id="phone"
              inputMode="numeric"
              autoComplete="tel-national"
              placeholder="98450 12345"
              className={`${authInput} pl-[4.4rem] tracking-wide`}
              value={phone}
              aria-invalid={error ? true : undefined}
              onChange={(e) =>
                setPhone(e.target.value.replace(/\D/g, "").slice(0, 10))
              }
            />
          </div>
        </div>
        {error && <FormError>{error}</FormError>}
        <Button type="submit" className={`${authPrimary} mt-1`}>
          Send code <ArrowRight aria-hidden />
        </Button>
      </form>
    );
  }

  return (
    <form
      onSubmit={verify}
      className="animate-rise flex flex-col gap-4"
      noValidate
    >
      <div className="flex flex-col gap-2">
        <FieldLabel
          htmlFor="code"
          hint={
            <button
              type="button"
              className="font-medium text-primary hover:underline underline-offset-4"
              onClick={() => {
                setStep("phone");
                setCode("");
                setError(null);
              }}
            >
              Change number
            </button>
          }
        >
          Code sent to +91 {phone.slice(0, 5)} {phone.slice(5)}
        </FieldLabel>
        {/* Six boxes drawn over one real input, so typing, pasting and SMS autofill all work. */}
        <div className="relative">
          <div aria-hidden className="grid grid-cols-6 gap-2">
            {Array.from({ length: 6 }, (_, i) => {
              const active =
                focused &&
                (i === code.length || (i === 5 && code.length === 6));
              return (
                <span
                  key={i}
                  className={cn(
                    "flex h-12 items-center justify-center rounded-xl border bg-white font-mono text-[20px] font-semibold shadow-[0_1px_2px_rgb(41_37_30/0.04)] transition-[border-color,box-shadow]",
                    active
                      ? "border-primary/60 ring-4 ring-primary/12"
                      : code[i]
                        ? "border-foreground/25"
                        : "border-black/[0.09]",
                    error && "border-red-400",
                  )}
                >
                  {code[i] ??
                    (active ? (
                      <span className="h-6 w-px animate-pulse bg-foreground/60" />
                    ) : (
                      ""
                    ))}
                </span>
              );
            })}
          </div>
          <input
            id="code"
            inputMode="numeric"
            autoComplete="one-time-code"
            className="absolute inset-0 size-full cursor-text opacity-0"
            value={code}
            maxLength={6}
            aria-invalid={error ? true : undefined}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            onChange={(e) =>
              setCode(e.target.value.replace(/\D/g, "").slice(0, 6))
            }
          />
        </div>
        <p className="text-[13px] text-muted-foreground">
          Demo: no SMS is sent. Any 6 digits work.
        </p>
      </div>
      {error && <FormError>{error}</FormError>}
      <Button type="submit" className={`${authPrimary} mt-1`} disabled={busy}>
        {busy && <Loader2 className="animate-spin" aria-hidden />} {submitLabel}
      </Button>
    </form>
  );
}
