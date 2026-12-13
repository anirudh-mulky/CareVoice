import type { DischargeOut } from "@/shared/api/client";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Bell, ChevronDown, FileText, History } from "lucide-react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { RemovePatient } from "@/features/doctor-dashboard/RemovePatient";
import { StatusBadge } from "@/features/doctor-dashboard/StatusBadge";
import { isDoctor, useMe } from "@/shared/auth";
import { PatientLinks } from "@/features/discharge/PatientLinks";
import { ReportTypeBadge } from "@/features/reports/ReportTypeBadge";
import { DoctorProfile } from "@/features/records/DoctorProfile";
import type { Timeline } from "@/shared/api/client";
import { LANGUAGES, isLang } from "@/shared/languages";
import { cn } from "@/shared/lib/utils";
import { Badge } from "@/shared/ui/badge";
import {
  getAdherence,
  getDischarge,
  getEpisodeReports,
  getReminders,
  getTimeline,
} from "./api";
import { PageSkeleton } from "@/shared/ui/skeleton";
import { CallButtons } from "@/shared/CallButtons";
import { RecoveryBrief } from "./RecoveryBrief";

const REFRESH_MS = 10_000;
const when = new Intl.DateTimeFormat("en-IN", {
  day: "numeric",
  month: "short",
  hour: "numeric",
  minute: "2-digit",
});
const TONE: Record<string, string> = {
  good: "bg-emerald-500",
  warning: "bg-amber-500",
  danger: "bg-red-600",
  neutral: "bg-black/25",
};
const ACTOR: Record<string, string> = {
  patient: "Patient",
  carer: "Carer",
  doctor: "Doctor",
  nurse: "Nurse",
  system: "CareVoice",
};
const REMINDER_STATUS: Record<string, string> = {
  pending: "Upcoming",
  done: "Sent",
  failed: "Failed",
  cancelled: "Cancelled",
};

const CARD = "rounded-[22px] bg-white shadow-[0_1px_2px_rgb(0_0_0/0.04)]";
const RING: Record<string, string> = {
  good: "ring-emerald-100",
  warning: "ring-amber-100",
  danger: "ring-red-100",
  neutral: "ring-black/[0.05]",
};

function TimelineList({ timeline }: { timeline: Timeline }) {
  if (timeline.entries.length === 0)
    return <p className="text-foreground/75">Nothing has happened yet.</p>;
  return (
    <ol className="relative flex flex-col" aria-label="Timeline">
      {timeline.entries.map((e, i) => (
        <li key={e.id} className="relative flex gap-4 pb-5 last:pb-0">
          {i < timeline.entries.length - 1 && (
            <span
              aria-hidden
              className="absolute top-5 bottom-0 left-[9px] w-px bg-black/[0.1]"
            />
          )}
          <span
            aria-hidden
            className={cn(
              "relative mt-1 size-[19px] shrink-0 rounded-full ring-[5px]",
              TONE[e.tone],
              RING[e.tone],
            )}
          />
          <div className="min-w-0 flex-1">
            <p className="font-medium text-[15.5px] leading-snug">
              {e.report_id ? (
                <Link
                  to={`/doctor/reports/${e.report_id}`}
                  className="text-primary underline-offset-4 hover:underline"
                >
                  {e.title}
                </Link>
              ) : (
                e.title
              )}
            </p>
            {e.detail && (
              <p
                className="mt-0.5 line-clamp-3 text-[14px] text-foreground/75"
                title={e.detail}
              >
                {e.detail}
              </p>
            )}
            <p className="mt-1 text-[13.5px] text-foreground/65 tabular-nums">
              <time dateTime={e.at}>{when.format(new Date(e.at))}</time> ·{" "}
              {ACTOR[e.actor] ?? e.actor}
            </p>
          </div>
        </li>
      ))}
    </ol>
  );
}

/** The doctor's view of one care episode: status, reports, reminders and the full timeline. */
export function PatientRecordPage() {
  const { dischargeId = "" } = useParams();
  const me = useMe();
  const navigate = useNavigate();
  const discharge = useQuery({
    queryKey: ["discharge", dischargeId],
    queryFn: () => getDischarge(dischargeId),
    refetchInterval: REFRESH_MS,
  });
  const reports = useQuery({
    queryKey: ["reports", "episode", dischargeId],
    queryFn: () => getEpisodeReports(dischargeId),
    refetchInterval: REFRESH_MS,
  });
  const reminders = useQuery({
    queryKey: ["reminders", dischargeId],
    queryFn: () => getReminders(dischargeId),
    refetchInterval: REFRESH_MS,
  });
  const adherence = useQuery({
    queryKey: ["adherence", dischargeId],
    queryFn: () => getAdherence(dischargeId),
    refetchInterval: REFRESH_MS,
  });
  const templateReminders =
    reminders.data?.filter((r) => r.kind !== "dose") ?? [];
  const nextDose = reminders.data?.find(
    (r) => r.kind === "dose" && r.status === "pending",
  );
  const timeline = useQuery({
    queryKey: ["timeline", dischargeId],
    queryFn: () => getTimeline(dischargeId),
    refetchInterval: REFRESH_MS,
  });

  if (discharge.isPending) return <PageSkeleton label="Loading patient" />;
  if (discharge.isError)
    return <p className="text-destructive">This patient could not be found.</p>;
  const d = discharge.data;
  const lang = d.patient.preferred_language;
  const alert = d.status === "alert";
  const langLabel = isLang(lang) ? LANGUAGES[lang].label : lang;

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-3">
        <Link
          to="/doctor"
          className="inline-flex w-fit items-center gap-1.5 text-[13.5px] font-medium text-foreground/65 hover:text-foreground"
        >
          <ArrowLeft className="size-4" aria-hidden /> Patients
        </Link>
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="flex items-center gap-4">
            <span
              aria-hidden
              className={cn(
                "flex size-14 shrink-0 items-center justify-center rounded-full font-display text-[24px] sm:size-16",
                alert
                  ? "bg-red-600 text-white"
                  : "bg-[oklch(0.93_0.03_150)] text-primary",
              )}
            >
              {d.patient.name.charAt(0)}
            </span>
            <div className="min-w-0">
              <h1 className="font-display text-[34px] leading-[1.05] font-medium tracking-[-0.02em] sm:text-[44px]">
                {d.patient.name}
                {d.patient.age != null && (
                  <span className="text-foreground/55">, {d.patient.age}</span>
                )}
              </h1>
              <p className="mt-1 text-[15px] text-foreground/75">
                {d.card.template_name}
                {d.card.side && ` (${d.card.side} side)`} · day {d.recovery_day}{" "}
                · {langLabel}
              </p>
              <Placement p={d.placement} />
              {d.card.allergies?.length || d.card.conditions?.length ? (
                <p className="mt-1 flex flex-wrap gap-1.5 text-[13px] font-medium">
                  {d.card.allergies?.map((a) => (
                    <span
                      key={a}
                      className="rounded-full bg-red-50 px-2.5 py-0.5 text-red-900 ring-1 ring-red-200"
                    >
                      Allergy: {a}
                    </span>
                  ))}
                  {d.card.conditions?.map((c) => (
                    <span
                      key={c}
                      className="rounded-full bg-black/[0.05] px-2.5 py-0.5 text-foreground/80"
                    >
                      {c}
                    </span>
                  ))}
                </p>
              ) : null}
            </div>
          </div>
          <div className="flex flex-col items-end gap-2">
            <StatusBadge status={d.status} />
            {d.status === "draft" && (
              <Link
                to={`/doctor/discharge/new?draft=${d.id}`}
                className="inline-flex h-10 items-center rounded-full bg-primary px-4 text-[14px] font-semibold text-primary-foreground hover:bg-primary/90"
              >
                Continue draft
              </Link>
            )}
            {d.can_remove && isDoctor(me.data) && (
              <RemovePatient
                dischargeId={d.id}
                name={d.patient.name}
                onRemoved={() => void navigate("/doctor")}
              />
            )}
          </div>
        </div>
        {d.removed_at && (
          <p className="rounded-xl bg-black/[0.04] px-4 py-3 text-[14px] text-foreground/80">
            Removed after the care days on{" "}
            {new Date(d.removed_at).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}.
            The patient no longer sees this stay; the hospital keeps the record.
          </p>
        )}
      </header>

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_24rem]">
        <div className="order-3 flex min-w-0 flex-col gap-6 xl:order-none">
          {d.status !== "draft" && <RecoveryBrief dischargeId={d.id} />}
          <section
            aria-labelledby="reports-title"
            className={cn(CARD, "p-5 sm:p-6")}
          >
            <h2
              id="reports-title"
              className="flex items-center gap-2 text-[18px] font-semibold"
            >
              <FileText className="size-5 text-foreground/70" aria-hidden />{" "}
              Reports
              {reports.data && reports.data.length > 0 && (
                <span className="font-normal text-foreground/65 tabular-nums">
                  {reports.data.length}
                </span>
              )}
            </h2>
            {reports.data?.length ? (
              <ul className="mt-4 flex flex-col gap-2" aria-label="Reports">
                {reports.data.map((r) => (
                  <li key={r.id}>
                    <Link
                      to={`/doctor/reports/${r.id}`}
                      className={cn(
                        "group flex items-start justify-between gap-3 rounded-2xl p-4 transition-colors",
                        r.type === "alert"
                          ? "bg-red-50 hover:bg-red-100/70"
                          : "bg-[oklch(0.965_0.004_90)] hover:bg-[oklch(0.94_0.006_90)]",
                      )}
                    >
                      <span className="min-w-0">
                        <span className="block text-[13.5px] font-medium text-foreground/70 tabular-nums">
                          Day {r.recovery_day ?? "?"} ·{" "}
                          {when.format(new Date(r.created_at))}
                          {r.reported_by === "carer" && " · by carer"}
                        </span>
                        <span className="mt-1 line-clamp-2 block text-[15.5px] leading-snug">
                          {r.summary_en}
                        </span>
                      </span>
                      <span className="flex shrink-0 items-center gap-2">
                        {r.status === "new" && (
                          <Badge variant="secondary">New</Badge>
                        )}
                        <ReportTypeBadge type={r.type} />
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-3 text-foreground/75">No reports yet.</p>
            )}
          </section>

          {d.status !== "draft" && <DoctorProfile dischargeId={d.id} />}

          <section
            aria-labelledby="timeline-title"
            className={cn(CARD, "p-5 sm:p-6")}
          >
            <h2
              id="timeline-title"
              className="flex items-center gap-2 text-[18px] font-semibold"
            >
              <History className="size-5 text-foreground/70" aria-hidden />{" "}
              Timeline
            </h2>
            <p className="mt-1 mb-5 text-[14.5px] text-foreground/75">
              Everything sent, played, answered and confirmed, with times.
              Read-only.
            </p>
            {timeline.data && <TimelineList timeline={timeline.data} />}
          </section>
        </div>

        {/* On phones the side column dissolves so calls and reminders come before the long timeline. */}
        <aside className="contents xl:sticky xl:top-6 xl:flex xl:flex-col xl:gap-4">
          {d.status !== "draft" && (
            <section
              aria-labelledby="call-title"
              className={cn(
                CARD,
                "order-1 flex flex-col gap-3 p-5 xl:order-none",
                alert && "ring-2 ring-red-200",
              )}
            >
              <h2 id="call-title" className="text-[16px] font-semibold">
                Contact
              </h2>
              <CallButtons
                contacts={d.contacts}
                urgent={alert}
                className="flex-col [&_a]:w-full [&_a]:justify-start [&_a]:rounded-2xl [&_a]:py-2.5 [&_li]:w-full"
              />
            </section>
          )}

          <section
            aria-labelledby="reminders-title"
            className={cn(CARD, "order-2 p-5 xl:order-none")}
          >
            <h2
              id="reminders-title"
              className="flex items-center gap-2 text-[16px] font-semibold"
            >
              <Bell className="size-4 text-foreground/70" aria-hidden />{" "}
              Reminders
            </h2>
            {adherence.data && (adherence.data.doses_sent > 0 || nextDose) && (
              <div className="mt-3 rounded-2xl bg-[oklch(0.965_0.012_150)] p-4">
                <p className="text-[13.5px] font-medium text-foreground/70">
                  Medicine doses taken
                </p>
                <p className="mt-0.5 text-[22px] font-semibold tabular-nums">
                  {adherence.data.doses_taken} of {adherence.data.doses_sent}
                  {adherence.data.doses_sent > 0 && (
                    <span className="ml-2 text-[15px] font-medium text-foreground/70">
                      {Math.round(
                        (adherence.data.doses_taken /
                          adherence.data.doses_sent) *
                          100,
                      )}
                      %
                    </span>
                  )}
                </p>
                {nextDose && (
                  <p className="mt-1 text-[14px] text-foreground/75">
                    Next: day {nextDose.day}, {nextDose.time}
                  </p>
                )}
              </div>
            )}
            {adherence.data?.unscheduled.length ? (
              <p className="mt-3 rounded-2xl bg-amber-50 px-4 py-3 text-[14px] text-amber-950 ring-1 ring-amber-200">
                No reminders for {adherence.data.unscheduled.join(", ")}: the
                app could not read how often. Check the dose.
              </p>
            ) : null}
            {templateReminders.length ? (
              <ul
                className="mt-3 flex flex-col divide-y divide-black/[0.06]"
                aria-label="Reminders"
              >
                {templateReminders.map((r) => (
                  <li
                    key={r.id}
                    className="flex items-start justify-between gap-3 py-3 first:pt-0 last:pb-0"
                  >
                    <span className="min-w-0 text-[15px] leading-snug">
                      <span className="block text-[13.5px] font-medium text-foreground/70 tabular-nums">
                        Day {r.day}, {r.time}
                      </span>
                      {r.text_en}
                    </span>
                    <Badge
                      variant={r.status === "done" ? "secondary" : "outline"}
                    >
                      {REMINDER_STATUS[r.status] ?? r.status}
                    </Badge>
                  </li>
                ))}
              </ul>
            ) : !nextDose ? (
              <p className="mt-3 text-[15px] text-foreground/75">
                No reminders scheduled.
              </p>
            ) : null}
          </section>

          {(d.card.extra_instructions.length > 0 ||
            (d.status !== "draft" && d.status !== "closed")) && (
            <section
              className={cn(
                CARD,
                "order-4 flex flex-col gap-3 p-5 xl:order-none",
              )}
            >
              {d.card.extra_instructions.length > 0 && (
                <p className="rounded-xl bg-[oklch(0.965_0.004_90)] px-3.5 py-2.5 text-[14.5px]">
                  <span className="font-semibold">
                    Your extra instructions:{" "}
                  </span>
                  {d.card.extra_instructions.join("; ")}
                </p>
              )}
              {d.status !== "draft" && d.status !== "closed" && (
                <details className="group [&_summary::-webkit-details-marker]:hidden">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-3 py-1 text-[15px] font-semibold">
                    Patient and carer links
                    <ChevronDown
                      className="size-4 text-foreground/70 transition-transform group-open:rotate-180"
                      aria-hidden
                    />
                  </summary>
                  <div className="pt-3">
                    <PatientLinks dischargeId={d.id} />
                  </div>
                </details>
              )}
            </section>
          )}
        </aside>
      </div>
    </div>
  );
}

/** Where the patient was admitted and who looks after them, as the hospital records it. */
function Placement({ p }: { p: DischargeOut["placement"] | undefined }) {
  if (!p) return null;
  const items: [string, string | null | undefined][] = [
    ["UHID", p.uhid],
    ["IP no.", p.ip_number],
    [
      "Ward",
      [p.ward, p.bed && `bed ${p.bed}`].filter(Boolean).join(", ") || null,
    ],
    ["Branch", p.branch],
    ["Consultant", p.consultant],
    ["Prepared by", p.prepared_by !== p.consultant ? p.prepared_by : null],
  ];
  const shown = items.filter(([, v]) => v);
  if (!shown.length) return null;
  return (
    <dl className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[13.5px]">
      {shown.map(([k, v]) => (
        <div key={k} className="flex gap-1.5">
          <dt className="text-foreground/55">{k}</dt>
          <dd className="font-medium text-foreground/85 tabular-nums">{v}</dd>
        </div>
      ))}
    </dl>
  );
}
