import { useMutation } from "@tanstack/react-query";
import { ArrowRight, ExternalLink, KeyRound, Link2, Smartphone } from "lucide-react";
import { type FormEvent, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuthOptions } from "@/shared/auth";
import { SimulateDayButton } from "@/features/demo/SimulateDayButton";
import type { Schemas } from "@/shared/api/client";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { sendCode, verifyCode } from "./api";
import { tokenFromLink } from "./patientLink";
import { PageSkeleton } from "@/shared/ui/skeleton";

/**
 * "I'm a patient". Real patients open the link their hospital sends them (by WhatsApp or SMS),
 * so on a real deploy this page says so and takes a pasted link. On the demo, a patient signs
 * in with their phone and a one-time code and sees only their own care.
 */
export function PatientPickerPage() {
  const options = useAuthOptions();
  if (options.isPending) return <PageSkeleton label="Loading" blocks={2} />;
  return options.data?.demo_login === true ? <PhoneLogin /> : <OpenYourLink />;
}

function OpenYourLink() {
  const navigate = useNavigate();
  const [link, setLink] = useState("");
  const [error, setError] = useState<string | null>(null);

  const open = (e: FormEvent) => {
    e.preventDefault();
    const token = tokenFromLink(link);
    if (!token) {
      setError("That doesn't look like a CareVoice link. Paste the whole link from the message.");
      return;
    }
    navigate(`/p/${token}`);
  };

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-6 py-8 sm:py-12">
      <div>
        <h1 className="font-display text-[36px] leading-[1.05] font-medium tracking-[-0.02em] sm:text-[52px]">
          Open your care card
        </h1>
        <p className="mt-3 max-w-xl text-[16.5px] leading-relaxed text-foreground/75">
          You don't need an account. After you go home, your hospital sends you a private link by WhatsApp or SMS. Open it
          to hear your care card in your language and tell your doctor how you feel.
        </p>
      </div>
      <form
        onSubmit={open}
        className="flex flex-col gap-3 rounded-[22px] bg-white p-5 shadow-[0_1px_2px_rgb(0_0_0/0.04)] sm:p-6"
      >
        <label htmlFor="patient-link" className="flex items-center gap-2 text-[15px] font-semibold">
          <Link2 className="size-4 text-primary" aria-hidden />
          Have your link? Paste it here
        </label>
        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            id="patient-link"
            value={link}
            onChange={(e) => {
              setLink(e.target.value);
              setError(null);
            }}
            inputMode="url"
            autoComplete="off"
            placeholder="https://…/p/…"
            className="min-h-12 flex-1 rounded-xl border border-black/10 bg-background px-4 text-[16px] outline-none focus:border-primary"
          />
          <Button type="submit" className="min-h-12 px-6">
            Open
            <ArrowRight aria-hidden />
          </Button>
        </div>
        {error && (
          <p role="alert" className="text-[14.5px] text-destructive">
            {error}
          </p>
        )}
      </form>
      <p className="text-[15px] text-foreground/70">
        Lost your link? Call the hospital ward you were discharged from and they can send it again.
      </p>
    </div>
  );
}

type MyLink = Schemas["MyLink"];

/**
 * Demo sign-in: the patient (or carer) types the phone number the hospital has for them and a
 * one-time code, and lands on their own care link. Nobody sees another patient.
 */
function PhoneLogin() {
  const navigate = useNavigate();
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [step, setStep] = useState<"phone" | "code">("phone");
  const [error, setError] = useState<string | null>(null);
  const [choices, setChoices] = useState<MyLink[] | null>(null);

  const send = useMutation({
    mutationFn: () => sendCode(phone),
    onSuccess: () => {
      setError(null);
      setStep("code");
    },
    onError: (e) => setError(e.message),
  });
  const verify = useMutation({
    mutationFn: () => verifyCode(phone, code),
    onSuccess: (links) => {
      if (links.length === 1 && links[0]) navigate(links[0].url);
      else setChoices(links);
    },
    onError: (e) => setError(e.message),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (step === "phone") send.mutate();
    else verify.mutate();
  };
  const field =
    "min-h-12 w-full rounded-xl border border-black/10 bg-background px-4 text-[18px] tracking-wide outline-none focus:border-primary";

  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-6 py-8 sm:py-12">
      <div>
        <Badge variant="outline">Demo</Badge>
        <h1 className="mt-3 font-display text-[36px] leading-[1.05] font-medium tracking-[-0.02em] sm:text-[52px]">
          Sign in with your phone
        </h1>
        <p className="mt-3 text-[16.5px] text-foreground/75">
          Use the mobile number you gave the hospital. You will see only your own care.
        </p>
      </div>

      {choices ? (
        <div className="flex flex-col gap-3 rounded-[22px] bg-white p-5 shadow-[0_1px_2px_rgb(0_0_0/0.04)] sm:p-6">
          <p className="text-[16px] font-semibold">This phone is linked to more than one person. Who are you?</p>
          {choices.map((l) => (
            <Button key={l.url} asChild variant={l.recipient_type === "patient" ? "default" : "outline"} className="min-h-12 justify-start">
              <Link to={l.url}>
                <ExternalLink aria-hidden />
                {l.recipient_type === "patient" ? l.name : `${l.name}, carer of ${l.patient_name}`}
              </Link>
            </Button>
          ))}
        </div>
      ) : (
        <form
          onSubmit={submit}
          className="flex flex-col gap-4 rounded-[22px] bg-white p-5 shadow-[0_1px_2px_rgb(0_0_0/0.04)] sm:p-6"
        >
          <label className="flex flex-col gap-2 text-[15px] font-semibold">
            <span className="flex items-center gap-2">
              <Smartphone className="size-4 text-primary" aria-hidden /> Mobile number
            </span>
            <input
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              disabled={step === "code"}
              inputMode="tel"
              autoComplete="tel"
              placeholder="90000 10003"
              className={field}
            />
          </label>
          {step === "code" && (
            <label className="flex flex-col gap-2 text-[15px] font-semibold">
              <span className="flex items-center gap-2">
                <KeyRound className="size-4 text-primary" aria-hidden /> One-time code
              </span>
              <input
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                inputMode="numeric"
                autoComplete="one-time-code"
                autoFocus
                placeholder="6 digits"
                className={field}
              />
              <span className="text-[14px] font-normal text-foreground/70">Demo: the code is always 123456.</span>
            </label>
          )}
          {error && (
            <p role="alert" className="text-[14.5px] text-destructive">
              {error}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" className="min-h-12 px-6" disabled={send.isPending || verify.isPending}>
              {step === "phone" ? "Get code" : "Sign in"}
              <ArrowRight aria-hidden />
            </Button>
            {step === "code" && (
              <Button
                type="button"
                variant="ghost"
                className="min-h-12"
                onClick={() => {
                  setStep("phone");
                  setCode("");
                  setError(null);
                }}
              >
                Change number
              </Button>
            )}
          </div>
        </form>
      )}

      <div className="flex flex-col gap-2 text-[14.5px] text-foreground/70">
        <p>Demo patients: Murugan 90000 10003, Roopa 90000 10005, Shankar 90000 10004. Carers use 90000 2000x.</p>
        <SimulateDayButton className="w-fit" />
      </div>
    </div>
  );
}
