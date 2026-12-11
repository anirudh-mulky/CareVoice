import { useQuery } from "@tanstack/react-query";
import { ArrowUpRight, ClipboardList, Plus } from "lucide-react";
import { Link } from "react-router-dom";
import { LANGUAGES, isLang } from "@/shared/languages";
import { UncheckedNote } from "@/shared/TranslationCheck";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { listTemplates } from "./api";
import { PageSkeleton } from "@/shared/ui/skeleton";

const TONES = [
  "bg-[oklch(0.93_0.03_150)] text-primary",
  "bg-[oklch(0.93_0.06_85)] text-[oklch(0.4_0.07_70)]",
  "bg-[oklch(0.93_0.04_40)] text-[oklch(0.45_0.09_40)]",
];

export function TemplatesPage() {
  const templates = useQuery({ queryKey: ["templates"], queryFn: listTemplates });
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-[34px] leading-[1.08] font-medium tracking-[-0.02em] sm:text-[46px]">Templates</h1>
          <p className="mt-1 max-w-xl text-[16px] text-foreground/75">
            Your standard instructions. A discharge uses one, so you only add what is different for each patient.
          </p>
        </div>
        <Button asChild size="lg" className="min-h-12 px-6">
          <Link to="/doctor/templates/new">
            <Plus aria-hidden /> New template
          </Link>
        </Button>
      </div>
      {templates.isPending && <PageSkeleton label="Loading templates" blocks={2} />}
      {templates.isError && <p className="text-destructive">Could not load templates.</p>}
      <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
        {templates.data?.map((t, i) => (
          <Link
            key={t.id}
            to={`/doctor/templates/${t.id}`}
            className="group flex flex-col gap-5 rounded-[22px] bg-white p-5 shadow-[0_1px_2px_rgb(0_0_0/0.04)] outline-none transition-transform hover:-translate-y-0.5 focus-visible:ring-[3px] focus-visible:ring-ring/50 sm:p-6"
          >
            <div className="flex items-start justify-between gap-3">
              <span className={`flex size-12 items-center justify-center rounded-2xl ${TONES[i % TONES.length]}`}>
                <ClipboardList className="size-6" aria-hidden />
              </span>
              <span
                aria-hidden
                className="grid size-9 place-items-center rounded-full text-foreground/60 ring-1 ring-black/10 transition-colors group-hover:bg-foreground group-hover:text-background"
              >
                <ArrowUpRight className="size-4" />
              </span>
            </div>
            <div>
              <h2 className="text-[20px] leading-tight font-semibold tracking-tight">{t.name}</h2>
              <p className="mt-1 text-[14.5px] text-foreground/70">Version {t.version}</p>
            </div>
            <dl className="grid grid-cols-3 gap-2">
              {[
                { n: t.red_flags, label: "Red flags", tone: "text-red-700" },
                { n: t.minor_symptoms, label: "Minor symptoms", tone: "text-amber-700" },
                { n: t.medicines, label: "Medicines", tone: "text-sky-700" },
              ].map((x) => (
                <div key={x.label} className="rounded-2xl bg-[oklch(0.965_0.004_90)] px-3 py-2.5">
                  <dd className={`text-[22px] leading-none font-semibold tabular-nums ${x.tone}`}>{x.n}</dd>
                  <dt className="mt-1 text-[12.5px] leading-tight font-medium text-foreground/70">{x.label}</dt>
                </div>
              ))}
            </dl>
            <div className="mt-auto flex flex-wrap gap-1.5">
              {t.languages.map((l) => (
                <Badge key={l} variant="secondary">
                  {isLang(l) ? LANGUAGES[l].label : l}
                </Badge>
              ))}
            </div>
            <UncheckedNote languages={t.unchecked_languages ?? []} />
          </Link>
        ))}
      </div>
    </div>
  );
}
