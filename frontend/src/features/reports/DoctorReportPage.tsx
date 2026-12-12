import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, ArrowLeft, ChevronDown, Pill, UserRound } from "lucide-react";
import { useEffect } from "react";
import { Link, useParams } from "react-router-dom";
import { StatusBadge } from "@/features/doctor-dashboard/StatusBadge";
import { ReportActionsPanel } from "@/features/outcomes/ReportActionsPanel";
import type { ReportDetail } from "@/shared/api/client";
import { LANGUAGES, isLang } from "@/shared/languages";
import { cn } from "@/shared/lib/utils";
import { Badge } from "@/shared/ui/badge";
import { getReport, markSeen } from "./api";
import { ReportTypeBadge } from "./ReportTypeBadge";
import { PageSkeleton } from "@/shared/ui/skeleton";
import { CallButtons } from "@/shared/CallButtons";

const REASONS: Record<string, string> = {
  red_flag: "Matches a red flag in your template",
  low_confidence: "The app was not sure what this means, so it is treated as urgent",
  low_stt_confidence: "The speech was hard to hear, so it is treated as urgent",
  minor_match: "Matches a minor symptom in your template",
  no_match: "Matches nothing in your template: please reply",
};

const languageLabel = (code: string) => (isLang(code) ? LANGUAGES[code].label : code);

const CARD = "rounded-[22px] bg-white shadow-[0_1px_2px_rgb(0_0_0/0.04)]";

function Facts({ report }: { report: ReportDetail }) {
  const time = new Date(report.created_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });
  return (
    <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-[22px] bg-black/[0.06] shadow-[0_1px_2px_rgb(0_0_0/0.04)]">
      <div className="bg-white p-4">
        <dt className="text-[13.5px] font-medium text-foreground/70">Recovery day</dt>
        <dd className="mt-1 text-[24px] leading-none font-semibold tracking-tight">Day {report.recovery_day ?? "?"}</dd>
      </div>
      <div className="bg-white p-4">
        <dt className="text-[13.5px] font-medium text-foreground/70">Language</dt>
        <dd className="mt-1 text-[18px] font-semibold">{languageLabel(report.language)}</dd>
      </div>
      <div className="bg-white p-4">
        <dt className="text-[13.5px] font-medium text-foreground/70">Template</dt>
        <dd className="mt-1 text-[15px] font-medium">{report.template_name}</dd>
      </div>
      <div className="bg-white p-4">
        <dt className="text-[13.5px] font-medium text-foreground/70">Received</dt>
        <dd className="mt-1 text-[15px] font-medium tabular-nums">{time}</dd>
      </div>
    </dl>
  );
}

/** The doctor's English report beside the patient's own words, with audio and medicines. */
export function DoctorReportPage() {
  const { reportId = "" } = useParams();
  const queryClient = useQueryClient();
  const report = useQuery({ queryKey: ["report", reportId], queryFn: () => getReport(reportId) });
  const isNew = report.data?.status === "new";

  // Opening a report marks it seen.
  useEffect(() => {
    if (!isNew) return;
    void markSeen(reportId).then((seen) => {
      queryClient.setQueryData(["report", reportId], seen);
      void queryClient.invalidateQueries({ queryKey: ["reports"] });
      void queryClient.invalidateQueries({ queryKey: ["discharges"] });
    });
  }, [isNew, reportId, queryClient]);

  if (report.isPending) return <PageSkeleton label="Loading report" />;
  if (report.isError) return <p className="text-destructive">This report could not be found.</p>;
  const r = report.data;
  const alert = r.type === "alert";

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-3">
        <Link
          to="/doctor"
          className="inline-flex w-fit items-center gap-1.5 text-[13.5px] font-medium text-foreground/55 hover:text-foreground"
        >
          <ArrowLeft className="size-4" aria-hidden /> Patients
        </Link>
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="flex items-center gap-4">
            <span
              aria-hidden
              className={cn(
                "flex size-14 shrink-0 items-center justify-center rounded-full font-display text-[24px] sm:size-16",
                alert ? "bg-red-600 text-white" : "bg-[oklch(0.93_0.03_150)] text-primary",
              )}
            >
              {r.patient_name.charAt(0)}
            </span>
            <div className="min-w-0">
              <h1 className="font-display text-[34px] leading-[1.05] font-medium tracking-[-0.02em] sm:text-[44px]">
                {r.patient_name}
                {r.patient_age != null && <span className="text-foreground/55">, {r.patient_age}</span>}
              </h1>
              <p className="mt-1 text-[15px] text-foreground/75">
                Symptom report ·{" "}
                <Link
                  to={`/doctor/patients/${r.discharge_id}`}
                  className="font-medium text-primary underline-offset-4 hover:underline"
                >
                  Patient record and timeline
                </Link>
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <ReportTypeBadge type={r.type} />
            {r.reported_by === "carer" && (
              <Badge variant="secondary">
                <UserRound aria-hidden /> Reported by carer
              </Badge>
            )}
            {r.needs_review && <Badge variant="destructive">Needs review</Badge>}
            <span className="flex items-center gap-1.5 rounded-full bg-white px-3 py-1 text-[13px] text-muted-foreground shadow-[0_1px_2px_rgb(0_0_0/0.04)]">
              Patient status <StatusBadge status={r.discharge_status} />
            </span>
          </div>
        </div>
      </header>

      {alert && (
        <div
          role="alert"
          className="flex flex-col gap-3 rounded-[22px] bg-[oklch(0.5_0.19_27)] p-5 text-white shadow-[0_18px_40px_-20px_oklch(0.5_0.19_27/0.8)] sm:flex-row sm:items-center sm:gap-5"
        >
          <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-white/15">
            <AlertTriangle className="size-5" aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[17px] font-semibold">Possible red flag: contact this patient today.</p>
            {r.red_flags.length > 0 && (
              <ul className="mt-2 flex flex-wrap gap-1.5">
                {r.red_flags.map((f) => (
                  <li key={f.id} className="rounded-full bg-white/15 px-3 py-1 text-[13.5px] font-medium">
                    {f.label_en}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_24rem]">
        <div className="order-3 flex min-w-0 flex-col gap-6 xl:order-none">
          <section aria-labelledby="said-title" className={cn(CARD, "flex flex-col gap-5 p-5 sm:p-6")}>
            <div>
              <h2 id="said-title" className="text-[15px] font-semibold text-foreground/75">
                What they reported
              </h2>
              <p className="mt-2 text-[21px] leading-snug font-medium tracking-tight text-foreground">{r.summary_en}</p>
            </div>

            <div className="rounded-2xl bg-[oklch(0.955_0.005_90)] p-4">
              <p className="text-[14px] font-semibold text-foreground/75">
                {r.reported_by === "carer" ? "The carer's" : "Their"} own words, in {languageLabel(r.language)}
              </p>
              <p className="mt-1.5 text-[18px] leading-snug text-foreground" lang={r.language}>
                “{r.transcript_native}”
              </p>
              {r.translation_en ? (
                <p className="mt-3 border-t border-black/[0.08] pt-3 text-[16px] text-foreground">
                  <span className="block text-[14px] font-semibold text-foreground/75">In English</span>“{r.translation_en}”
                </p>
              ) : (
                <p className="mt-3 border-t border-black/[0.08] pt-3 text-[14.5px] text-foreground/75">
                  No full translation available (demo translator). The summary above lists what was recognised.
                </p>
              )}
              {r.audio_url ? (
                <audio controls src={r.audio_url} className="mt-3 h-10 w-full" aria-label="Original recording" />
              ) : (
                <p className="mt-3 text-[14px] text-foreground/70">No recording (typed, or the browser could not record).</p>
              )}
            </div>

            <details className="group rounded-2xl ring-1 ring-black/[0.08] [&_summary::-webkit-details-marker]:hidden">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3.5 text-[15px] font-semibold">
                <span>
                  How the app understood this
                  <span className="ml-2 font-normal text-foreground/70">
                    {r.symptoms.length} symptom{r.symptoms.length === 1 ? "" : "s"}
                  </span>
                </span>
                <ChevronDown
                  className="size-4 shrink-0 text-foreground/70 transition-transform group-open:rotate-180"
                  aria-hidden
                />
              </summary>
              <div className="flex flex-col gap-4 border-t border-black/[0.08] px-4 py-4 text-[15px]">
                {r.symptoms.length === 0 ? (
                  <p className="text-foreground/75">No listed symptom was recognised.</p>
                ) : (
                  <ul className="flex flex-col gap-2">
                    {r.symptoms.map((s) => (
                      <li key={s.name_en}>
                        <span className="font-semibold capitalize">{s.name_en}</span>
                        <span className="text-foreground/75">
                          {" "}
                          · {[s.body_part, s.severity_words, s.onset, s.duration].filter(Boolean).join(" · ") || "no details"}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
                <ul className="flex flex-col gap-1 text-foreground/75">
                  {r.reasons.map((reason) => (
                    <li key={reason}>
                      Why “{r.type}”: {REASONS[reason] ?? reason}
                    </li>
                  ))}
                </ul>
                {r.read_back_native && (
                  <p>
                    <span className="block font-medium text-foreground/75">Read back to the patient, who said yes</span>
                    <span lang={r.language}>{r.read_back_native}</span>
                  </p>
                )}
                {r.stt_confidence != null && (
                  <p className="text-foreground/75">Speech recognition confidence: {Math.round(r.stt_confidence * 100)}%</p>
                )}
              </div>
            </details>
          </section>

          <ReportActionsPanel reportId={r.id} />
        </div>

        {/* On phones the aside dissolves so the facts and call buttons come before the long report. */}
        <aside className="contents xl:sticky xl:top-6 xl:flex xl:flex-col xl:gap-4">
          <div className="order-1 xl:order-none">
            <Facts report={r} />
          </div>
          <section
            aria-labelledby="call-title"
            className={cn(CARD, "order-2 flex flex-col gap-3 p-5 xl:order-none", alert && "ring-2 ring-red-200")}
          >
            <h2 id="call-title" className="text-[16px] font-semibold">
              What to do
            </h2>
            <CallButtons
              contacts={r.contacts}
              urgent={alert}
              className="flex-col [&_a]:w-full [&_a]:justify-start [&_a]:rounded-2xl [&_a]:py-2.5 [&_li]:w-full"
            />
          </section>
          <section aria-labelledby="meds-title" className={cn(CARD, "order-4 p-5 xl:order-none")}>
            <h2 id="meds-title" className="flex items-center gap-2 text-[16px] font-semibold">
              <Pill className="size-4 text-sky-700" aria-hidden /> Medicines on the care card
            </h2>
            <ul className="mt-3 flex flex-col divide-y divide-black/[0.06]">
              {r.medicines.map((m) => (
                <li key={m.name} className="py-2.5 first:pt-0 last:pb-0">
                  <span className="block text-[14.5px] font-medium">{m.name}</span>
                  <span className="block text-[14px] text-foreground/75">{m.instructions}</span>
                </li>
              ))}
            </ul>
            {r.extra_instructions.length > 0 && (
              <p className="mt-3 rounded-xl bg-[oklch(0.955_0.005_90)] px-3 py-2 text-[13.5px]">
                <span className="font-medium">Your extra instructions: </span>
                {r.extra_instructions.join("; ")}
              </p>
            )}
          </section>
        </aside>
      </div>
    </div>
  );
}
