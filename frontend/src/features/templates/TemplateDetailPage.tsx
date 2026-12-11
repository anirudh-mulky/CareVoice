import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FieldMic } from "@/shared/FieldMic";
import { toNumber } from "@/shared/dictation";
import { AlertTriangle, ArrowLeft, Check, Pencil, ShieldAlert } from "lucide-react";
import type { ReactNode } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { LANGUAGES, isLang } from "@/shared/languages";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { cn } from "@/shared/lib/utils";
import { NOT_CHECKED } from "@/shared/TranslationCheck";
import { getTemplate, markTranslationChecked } from "./api";
import { PageSkeleton } from "@/shared/ui/skeleton";

function Section({
  title,
  children,
  tone,
  className,
}: {
  title: string;
  children: ReactNode;
  tone?: "danger";
  className?: string;
}) {
  return (
    <section
      className={cn(
        "rounded-[22px] bg-white p-5 shadow-[0_1px_2px_rgb(0_0_0/0.04)] sm:p-6",
        tone === "danger" && "ring-1 ring-red-200",
        className,
      )}
    >
      <h2 className={cn("mb-4 flex items-center gap-2 text-[18px] font-semibold", tone === "danger" && "text-red-800")}>
        {tone === "danger" && (
          <span className="flex size-8 items-center justify-center rounded-full bg-red-600 text-white">
            <AlertTriangle className="size-4" aria-hidden />
          </span>
        )}
        {title}
      </h2>
      {children}
    </section>
  );
}

function Bullets({ items, mark }: { items: string[]; mark: string }) {
  if (!items.length) return <p className="text-foreground/75">None</p>;
  return (
    <ul className="flex flex-col gap-2.5 text-[15.5px] leading-snug">
      {items.map((i) => (
        <li key={i} className="flex gap-3">
          <span aria-hidden className={cn("mt-1.5 size-2 shrink-0 rounded-full", mark)} />
          {i}
        </li>
      ))}
    </ul>
  );
}

type Check = { language: string; verified_by?: string | null; verified_at?: string | null };

/** Each translation, checked or not; a doctor can mark one checked once a native speaker read it. */
function Translations({ id, version, checks }: { id: string; version: number; checks: Check[] }) {
  const queryClient = useQueryClient();
  const mark = useMutation({
    mutationFn: (lang: "kn" | "hi" | "ta") => markTranslationChecked(id, lang, version),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["template", id] });
      void queryClient.invalidateQueries({ queryKey: ["templates"] });
      void queryClient.invalidateQueries({ queryKey: ["discharge-templates"] });
    },
  });
  if (!checks.length) return null;
  return (
    <Section title="Translations">
      <ul className="flex flex-col divide-y divide-black/[0.06]">
        {checks.map((c) => (
          <li key={c.language} className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
            <div className="min-w-0">
              <p className="text-[15.5px] font-semibold">{isLang(c.language) ? LANGUAGES[c.language].label : c.language}</p>
              {c.verified_by ? (
                <p className="mt-0.5 flex items-center gap-1.5 text-[14px] text-primary">
                  <Check className="size-4" aria-hidden /> Checked · marked by {c.verified_by}
                  {c.verified_at && ` on ${new Date(c.verified_at).toLocaleDateString()}`}
                </p>
              ) : (
                <p className="mt-0.5 flex items-center gap-1.5 text-[14px] text-amber-800">
                  <ShieldAlert className="size-4" aria-hidden /> {NOT_CHECKED}
                </p>
              )}
            </div>
            {!c.verified_by && (c.language === "kn" || c.language === "hi" || c.language === "ta") && (
              <Button
                variant="outline"
                size="sm"
                disabled={mark.isPending}
                onClick={() => mark.mutate(c.language as "kn" | "hi" | "ta")}
              >
                Mark as checked
              </Button>
            )}
          </li>
        ))}
      </ul>
      {mark.isError && <p className="mt-3 text-[14px] text-red-800">Could not save. Please try again.</p>}
    </Section>
  );
}

export function TemplateDetailPage() {
  const { templateId = "" } = useParams();
  const [params, setParams] = useSearchParams();
  const version = params.get("version") ? Number(params.get("version")) : undefined;
  const tpl = useQuery({ queryKey: ["template", templateId, version], queryFn: () => getTemplate(templateId, version) });

  if (tpl.isPending) return <PageSkeleton label="Loading template" />;
  if (tpl.isError) return <p className="text-destructive">Template not found.</p>;
  const t = tpl.data;
  const medicines = t.medicines ?? [];
  const minors = t.minor_symptoms ?? [];
  const reminders = t.reminders ?? [];

  return (
    <div className="flex flex-col gap-6">
      <Link
        to="/doctor/templates"
        className="inline-flex w-fit items-center gap-1.5 text-[13.5px] font-medium text-foreground/65 hover:text-foreground"
      >
        <ArrowLeft className="size-4" aria-hidden /> All templates
      </Link>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-[34px] leading-[1.08] font-medium tracking-[-0.02em] sm:text-[46px]">{t.name}</h1>
          <p className="mt-1 text-[16px] text-foreground/75">
            {t.condition} · follow-up on day {t.follow_up_day ?? "—"}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {t.languages.map((l) => (
            <Badge key={l} variant="secondary">
              {isLang(l) ? LANGUAGES[l].label : l}
            </Badge>
          ))}
          {t.versions.length > 1 && (
            <FieldMic
              size="sm"
              label="Say a version number"
              parse={(spoken) => {
                const v = toNumber(spoken);
                return v !== null && t.versions.includes(Number(v)) ? v : null;
              }}
              hint={`Say a version: ${t.versions.join(", ")}.`}
              onValue={(v) => setParams({ version: v })}
            />
          )}
          {t.versions.length > 1 && (
            <select
              aria-label="Version"
              value={t.version}
              onChange={(e) => setParams({ version: e.target.value })}
              className="h-10 rounded-full border border-black/10 bg-white px-3 text-[14px]"
            >
              {t.versions.map((v) => (
                <option key={v} value={v}>
                  Version {v}
                </option>
              ))}
            </select>
          )}
          {t.version === Math.max(...t.versions) ? (
            <Button asChild size="lg">
              <Link to={`/doctor/templates/${t.id}/edit`}>
                <Pencil aria-hidden /> Edit template
              </Link>
            </Button>
          ) : (
            <span className="text-[14px] text-foreground/70">Older version (read-only)</span>
          )}
        </div>
      </div>

      <div className="grid items-start gap-6 xl:grid-cols-2">
        <div className="flex flex-col gap-6">
          <Translations id={t.id} version={t.version} checks={t.checks ?? []} />
          <Section title="Red flags: come to hospital today" tone="danger">
            <Bullets items={t.red_flags.map((f) => f.label_en)} mark="bg-red-600" />
          </Section>

          <Section title="Medicines">
            {medicines.length ? (
              <ul className="flex flex-col divide-y divide-black/[0.06]">
                {medicines.map((m) => (
                  <li key={m.name} className="flex flex-col gap-1 py-3 first:pt-0 last:pb-0">
                    <span className="text-[15.5px] font-semibold">{m.name}</span>
                    <span className="text-[14.5px] text-foreground/75">
                      {[m.dose, m.frequency, m.duration_days != null ? `${m.duration_days} days` : null]
                        .filter(Boolean)
                        .join(" · ") || "—"}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-foreground/75">None</p>
            )}
          </Section>

          <div className="grid gap-6 sm:grid-cols-2">
            <Section title="Do">
              <Bullets items={t.dos ?? []} mark="bg-emerald-600" />
            </Section>
            <Section title="Don't">
              <Bullets items={t.donts ?? []} mark="bg-red-500" />
            </Section>
          </div>
        </div>

        <div className="flex flex-col gap-6">
          <Section title="Minor symptoms and your remedies">
            <dl className="flex flex-col gap-2">
              {minors.map((m) => (
                <div key={m.id} className="rounded-2xl bg-[oklch(0.965_0.004_90)] p-3.5">
                  <dt className="text-[15px] font-semibold">{m.symptom_en}</dt>
                  <dd className="mt-0.5 text-[14.5px] text-foreground/75">{m.remedy_en}</dd>
                </div>
              ))}
            </dl>
          </Section>

          <Section title="Reminders">
            <ul className="flex flex-col divide-y divide-black/[0.06]">
              {reminders.map((r) => (
                <li key={`${r.day}-${r.time}`} className="flex gap-3 py-3 first:pt-0 last:pb-0">
                  <span className="shrink-0 rounded-full bg-[oklch(0.93_0.03_150)] px-2.5 py-1 text-[13px] font-semibold text-primary tabular-nums">
                    Day {r.day}, {r.time}
                  </span>
                  <span className="text-[15px] leading-snug">{r.message_en}</span>
                </li>
              ))}
            </ul>
          </Section>
        </div>
      </div>
    </div>
  );
}
