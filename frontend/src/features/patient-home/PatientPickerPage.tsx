import { useQuery } from "@tanstack/react-query";
import { ExternalLink } from "lucide-react";
import { Link } from "react-router-dom";
import { SimulateDayButton } from "@/features/demo/SimulateDayButton";
import { LANGUAGES, isLang } from "@/shared/languages";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { getDemoLinks } from "./api";
import { PageSkeleton } from "@/shared/ui/skeleton";

/**
 * Demo entry for "I'm a patient". Real patients open the link their hospital sends them
 * (by WhatsApp or SMS in production); here you can pick a demo patient.
 */
export function PatientPickerPage() {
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
