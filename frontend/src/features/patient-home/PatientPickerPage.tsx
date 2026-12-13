import { useQuery } from "@tanstack/react-query";
import { ArrowRight, ExternalLink, Link2 } from "lucide-react";
import { type FormEvent, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuthOptions } from "@/shared/auth";
import { SimulateDayButton } from "@/features/demo/SimulateDayButton";
import { LANGUAGES, isLang } from "@/shared/languages";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { getDemoLinks } from "./api";
import { tokenFromLink } from "./patientLink";
import { PageSkeleton } from "@/shared/ui/skeleton";

/**
 * "I'm a patient". Real patients open the link their hospital sends them (by WhatsApp or SMS),
 * so on a real deploy this page says so and takes a pasted link. Only while the server runs the
 * open demo does it list the demo patients to pick from.
 */
export function PatientPickerPage() {
  const options = useAuthOptions();
  if (options.isPending) return <PageSkeleton label="Loading" blocks={2} />;
  return options.data?.demo_login === true ? <DemoPatientPicker /> : <OpenYourLink />;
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

function DemoPatientPicker() {
  const links = useQuery({ queryKey: ["demo-links"], queryFn: getDemoLinks });
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 py-8 sm:py-12">
      <div>
        <Badge variant="outline">Demo</Badge>
        <h1 className="mt-3 font-display text-[36px] leading-[1.05] font-medium tracking-[-0.02em] sm:text-[52px]">
          Open a patient's link
        </h1>
        <p className="mt-3 max-w-2xl text-[16.5px] text-foreground/75">
          Patients don't log in. Each one gets a private link from the hospital, the same link a WhatsApp message would carry.
          Pick a demo patient to open theirs.
        </p>
        <div className="mt-3">
          <SimulateDayButton className="w-fit" />
        </div>
      </div>
      {links.isPending && <PageSkeleton label="Loading patients" blocks={2} />}
      {links.isError && <p className="text-destructive">Could not load demo patients.</p>}
      {links.data?.length === 0 && (
        <p className="text-foreground/75">
          No discharges have been sent yet.{" "}
          <Link to="/doctor/discharge/new" className="underline">
            Discharge a patient
          </Link>{" "}
          first.
        </p>
      )}
      {links.data && links.data.length > 0 && (
        <ul className="flex flex-col gap-3">
          {links.data.map((d) => (
            <li
              key={d.patient_name}
              className="flex flex-col gap-4 rounded-[22px] bg-white p-5 shadow-[0_1px_2px_rgb(0_0_0/0.04)] sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="flex items-center gap-4">
                <span
                  aria-hidden
                  className="flex size-12 shrink-0 items-center justify-center rounded-full bg-[oklch(0.93_0.03_150)] font-display text-[20px] text-primary"
                >
                  {d.patient_name.charAt(0)}
                </span>
                <div>
                  <p className="font-display text-[26px] leading-tight font-medium tracking-tight">{d.patient_name}</p>
                  <p className="text-[15px] text-foreground/75">
                    {d.template_name} · {isLang(d.language) ? LANGUAGES[d.language].label : d.language}
                  </p>
                </div>
              </div>
              <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:justify-end">
                {d.links.map((l) => (
                  <Button
                    key={l.url}
                    asChild
                    variant={l.recipient_type === "patient" ? "default" : "outline"}
                    className="min-h-11 justify-start sm:justify-center"
                  >
                    <Link to={l.url}>
                      <ExternalLink aria-hidden />
                      {l.recipient_type === "patient" ? "Open as patient" : `Open as carer (${l.name}, ${l.relation})`}
                    </Link>
                  </Button>
                ))}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
