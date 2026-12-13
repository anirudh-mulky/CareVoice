import {
  keepPreviousData,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { FieldMic } from "@/shared/FieldMic";
import {
  ArrowUpRight,
  CalendarCheck,
  CheckCircle2,
  ChevronDown,
  Clock,
  HeadphoneOff,
  Link2,
  Search,
  UserRound,
} from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { isDoctor, type StaffView, useMe } from "@/shared/auth";
import { PatientLinks } from "@/features/discharge/PatientLinks";
import { listReports } from "@/features/reports/api";
import { ReportTypeBadge } from "@/features/reports/ReportTypeBadge";
import { LANGUAGES, isLang } from "@/shared/languages";
import { cn } from "@/shared/lib/utils";
import { Badge } from "@/shared/ui/badge";
import { Skeleton } from "@/shared/ui/skeleton";
import { closeEpisode, type DischargeFilter, listDischarges } from "./api";
import { DeleteDraft } from "./DeleteDraft";
import { RemovePatient } from "./RemovePatient";
import { StatusBadge } from "./StatusBadge";

const FILTERS: { value: DischargeFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "alert", label: "Alert" },
  { value: "needs_followup", label: "Needs follow-up" },
  { value: "sent", label: "Sent" },
  { value: "understood", label: "Understood" },
  { value: "draft", label: "Draft" },
];
const REFRESH_MS = 10_000;

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("");
}

type Tile = {
  label: string;
  value: number | undefined;
  tone: string;
  filter?: DischargeFilter;
  urgent?: boolean;
  hint: string;
};

/** Numbers at a glance; the ones tied to a status filter the patient list. */
function StatTiles({
  tiles,
  active,
  onPick,
}: {
  tiles: Tile[];
  active: DischargeFilter;
  onPick: (f: DischargeFilter) => void;
}) {
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {tiles.map(({ label, value, tone, filter, urgent, hint }) => {
        // DOM order is value, label, hint; the label shows on top via CSS order.
        const body = (
          <>
            <span
              className={cn(
                "order-2 mt-auto block pt-5 text-[38px] leading-none font-semibold tracking-[-0.04em] tabular-nums sm:text-[44px]",
                urgent ? "text-white" : tone,
              )}
            >
              {value ?? "–"}
            </span>
            <span
              className={cn(
                "order-1 block pr-10 text-[14.5px] leading-tight font-semibold",
                urgent ? "text-white" : "text-foreground/85",
              )}
            >
              {label}
            </span>
            <span
              className={cn(
                "order-3 mt-2 hidden text-[12.5px] sm:block",
                urgent ? "text-white/75" : "text-muted-foreground",
              )}
            >
              {hint}
            </span>
            {filter && (
              <span
                aria-hidden
                className={cn(
                  "absolute top-3.5 right-3.5 grid size-8 place-items-center rounded-full ring-1 transition-colors",
                  urgent
                    ? "text-white ring-white/30"
                    : "text-foreground/60 ring-black/10",
                  filter &&
                    (urgent
                      ? "group-hover:bg-white/15"
                      : "group-hover:bg-foreground group-hover:text-background"),
                )}
              >
                <ArrowUpRight className="size-4" />
              </span>
            )}
          </>
        );
        const base = cn(
          "group relative flex min-h-[124px] flex-col items-start rounded-[22px] bg-white p-4 text-left shadow-[0_1px_2px_rgb(0_0_0/0.04)] sm:min-h-[148px] sm:p-5",
          urgent &&
            "bg-[oklch(0.52_0.19_27)] shadow-[0_18px_36px_-18px_oklch(0.52_0.19_27/0.8)]",
        );
        return filter ? (
          <button
            key={label}
            type="button"
            aria-label={`Show ${label.toLowerCase()} (${value ?? 0})`}
            onClick={() => onPick(active === filter ? "all" : filter)}
            className={cn(
              base,
              "transition-transform hover:-translate-y-0.5",
              active === filter &&
                "ring-2 ring-primary ring-offset-2 ring-offset-background",
            )}
          >
            {body}
          </button>
        ) : (
          <div key={label} className={base}>
            {body}
          </div>
        );
      })}
    </div>
  );
}

function timeAgo(iso: string | null | undefined): string {
  if (!iso) return "";
  const minutes = Math.max(
    0,
    Math.round((Date.now() - new Date(iso).getTime()) / 60_000),
  );
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  return hours < 24 ? `${hours}h ago` : `${Math.round(hours / 24)}d ago`;
}

/** "Waiting 25 min" / "Waiting 3 h" / "Waiting 11 days" since the alert came in. */
function waitingFor(iso: string | null | undefined): string {
  if (!iso) return "";
  const minutes = Math.max(
    1,
    Math.round((Date.now() - new Date(iso).getTime()) / 60_000),
  );
  if (minutes < 60) return `Waiting ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `Waiting ${hours} h`;
  const days = Math.floor(hours / 24);
  return `Waiting ${days} day${days === 1 ? "" : "s"}`;
}

function NewReports() {
  const reports = useQuery({
    queryKey: ["reports", "new"],
    queryFn: () => listReports("new"),
    refetchInterval: REFRESH_MS,
  });
  // Open alerts stay here until the doctor marks them handled, opened or not.
  const alerts = useQuery({
    queryKey: ["discharges", "alert", ""],
    queryFn: () => listDischarges("alert", ""),
    refetchInterval: REFRESH_MS,
  });
  const openAlerts = [...(alerts.data ?? [])].sort((a, b) =>
    (a.alert_since ?? "").localeCompare(b.alert_since ?? ""),
  );
  const alertReportIds = new Set(openAlerts.map((a) => a.alert_report_id));
  const others = (reports.data ?? []).filter((r) => !alertReportIds.has(r.id));
  const count = openAlerts.length + others.length;
  return (
    <section
      aria-labelledby="inbox-title"
      className="flex flex-1 flex-col overflow-hidden rounded-[22px] bg-white shadow-[0_1px_2px_rgb(0_0_0/0.04)]"
    >
      <div className="flex items-center justify-between gap-3 px-4 pt-5 pb-3 sm:px-5">
        <h2
          id="inbox-title"
          className="text-[18px] leading-tight font-semibold tracking-tight"
        >
          Needs attention
        </h2>
        {count > 0 && (
          <span className="rounded-full bg-foreground px-2.5 text-[12.5px] leading-6 font-semibold text-background tabular-nums">
            {count} open
          </span>
        )}
      </div>
      {(reports.isPending || alerts.isPending) && (
        <div className="flex flex-col gap-2 px-5 pb-5" aria-hidden>
          <Skeleton className="h-16" />
          <Skeleton className="h-16" />
        </div>
      )}
      {reports.data && alerts.data && count === 0 && (
        <p className="flex items-center gap-2 px-5 pb-6 text-[15px] text-muted-foreground">
          <CheckCircle2
            className="size-4 shrink-0 text-emerald-600"
            aria-hidden
          />{" "}
          All caught up. New symptom reports appear here.
        </p>
      )}
      {openAlerts.length > 0 && (
        <ul
          className="flex flex-col gap-2 px-3 pb-2 sm:px-4"
          aria-label="Open alerts"
        >
          {openAlerts.map((a) => (
            <li key={a.id}>
              <Link
                to={
                  a.alert_report_id
                    ? `/doctor/reports/${a.alert_report_id}`
                    : `/doctor/patients/${a.id}`
                }
                className="group relative flex min-h-[72px] items-start gap-3 rounded-2xl bg-red-50 p-3.5 ring-1 ring-red-300 transition-colors hover:bg-red-100/70"
              >
                <span
                  className="flex size-10 shrink-0 items-center justify-center rounded-full bg-red-600 font-display text-[16px] text-white"
                  aria-hidden
                >
                  {initials(a.patient_name)}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-[15px] font-semibold text-red-800">
                      {a.patient_name}
                    </p>
                    <StatusBadge status="alert" />
                    {!a.alert_opened && (
                      <span className="rounded-full bg-red-600 px-2 py-0.5 text-[11.5px] font-semibold text-white">
                        Not opened yet
                      </span>
                    )}
                    {a.alert_escalated_to && (
                      <span
                        title={a.alert_escalated_text ?? undefined}
                        className="rounded-full bg-red-950 px-2 py-0.5 text-[11.5px] font-semibold text-white"
                      >
                        {a.alert_escalated_to === "ward"
                          ? "Escalated to the ward"
                          : "Escalated to colleagues"}
                      </span>
                    )}
                  </div>
                  <p className="mt-1.5 flex items-center gap-1.5 text-[14px] font-semibold text-red-800 tabular-nums">
                    <Clock className="size-3.5" aria-hidden />{" "}
                    {waitingFor(a.alert_since)}
                  </p>
                  {a.alert_escalated_text && (
                    <p className="mt-1 text-[13px] text-red-900/80">
                      {a.alert_escalated_text}
                    </p>
                  )}
                  <p className="mt-1 text-[12.5px] text-foreground/70 tabular-nums">
                    {a.template_name} · Day {a.recovery_day} ·{" "}
                    {a.alert_opened
                      ? "Opened, not handled yet"
                      : "Call or open the alert"}
                  </p>
                </div>
                <span
                  aria-hidden
                  className="grid size-8 shrink-0 place-items-center rounded-full bg-red-600 text-white transition-colors group-hover:bg-red-700"
                >
                  <ArrowUpRight className="size-4" />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {others.length > 0 && (
        <ul
          className="flex flex-col gap-2 px-3 pb-3 sm:px-4 sm:pb-4"
          aria-label="New reports"
        >
          {others.map((r) => (
            <li key={r.id}>
              <Link
                to={`/doctor/reports/${r.id}`}
                className={cn(
                  "group relative flex min-h-[72px] items-start gap-3 rounded-2xl bg-[oklch(0.97_0.004_90)] p-3.5 transition-colors hover:bg-[oklch(0.95_0.006_90)]",
                  r.type === "alert" &&
                    "bg-red-50 ring-1 ring-red-200 hover:bg-red-100/70",
                )}
              >
                <span
                  className={cn(
                    "flex size-10 shrink-0 items-center justify-center rounded-full font-display text-[16px]",
                    r.type === "alert"
                      ? "bg-red-600 text-white"
                      : r.type === "minor"
                        ? "bg-amber-200 text-amber-950"
                        : "bg-sky-100 text-sky-900",
                  )}
                  aria-hidden
                >
                  {initials(r.patient_name)}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-[15px] font-semibold">
                      {r.patient_name}
                    </p>
                    <ReportTypeBadge type={r.type} />
                    {r.reported_by === "carer" && (
                      <Badge variant="outline">
                        <UserRound aria-hidden /> Carer
                      </Badge>
                    )}
                  </div>
                  <p
                    className={cn(
                      "mt-1.5 line-clamp-2 text-[14px] leading-[1.45]",
                      "text-foreground/80",
                    )}
                  >
                    {r.summary_en}
                  </p>
                  <p
                    className={cn(
                      "mt-1.5 text-[12.5px] tabular-nums",
                      "text-foreground/65",
                    )}
                  >
                    Day {r.recovery_day ?? "?"} after discharge ·{" "}
                    {timeAgo(r.created_at)}
                  </p>
                </div>
                <span
                  aria-hidden
                  className="grid size-8 shrink-0 place-items-center rounded-full bg-white text-foreground/60 ring-1 ring-black/5 transition-colors group-hover:bg-foreground group-hover:text-background"
                >
                  <ArrowUpRight className="size-4" />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <p className="mx-3 mt-auto mb-3 flex items-start gap-2.5 rounded-2xl bg-[oklch(0.93_0.03_150)] p-3.5 text-[13px] leading-snug text-foreground/70 sm:mx-4 sm:mb-4">
        <CheckCircle2
          className="mt-px size-4 shrink-0 text-primary"
          aria-hidden
        />
        Reports arrive translated into English. Alerts also ring this page and
        turn the tab title red.
      </p>
    </section>
  );
}

/** Doctor dashboard: numbers at a glance, what needs attention, and every patient. */
const VIEW_LABEL: Record<StaffView, string> = {
  mine: "My patients",
  department: "My department",
  ward: "My ward",
  branch: "Whole branch",
  org: "All branches",
};

export function DoctorHomePage() {
  const me = useMe();
  const [filter, setFilter] = useState<DischargeFilter>("all");
  const [search, setSearch] = useState("");
  const views = me.data?.views ?? [];
  const [picked, setPicked] = useState<StaffView | null>(null);
  // Their default view (a consultant: their own patients) unless they pick another.
  const view = picked && views.includes(picked) ? picked : undefined;
  const discharges = useQuery({
    queryKey: ["discharges", filter, search.trim(), view ?? ""],
    queryFn: () => listDischarges(filter, search, view),
    refetchInterval: REFRESH_MS,
    placeholderData: keepPreviousData,
  });
  // Unfiltered list for the tiles (the same query as the default list, so usually cached).
  const everyone = useQuery({
    queryKey: ["discharges", "all", "", view ?? ""],
    queryFn: () => listDischarges("all", "", view),
    refetchInterval: REFRESH_MS,
  });
  const newReports = useQuery({
    queryKey: ["reports", "new"],
    queryFn: () => listReports("new"),
    refetchInterval: REFRESH_MS,
  });
  const [openLinks, setOpenLinks] = useState<string | null>(null);
  const [confirmClose, setConfirmClose] = useState<string | null>(null);
  const queryClient = useQueryClient();
  const close = (id: string) =>
    void closeEpisode(id).then(() => {
      setConfirmClose(null);
      void queryClient.invalidateQueries({ queryKey: ["discharges"] });
    });

  const all = everyone.data;
  const count = (pred: (d: NonNullable<typeof all>[number]) => boolean) =>
    all?.filter(pred).length;
  const tiles: Tile[] = [
    {
      label: "Alerts",
      value: count((d) => d.status === "alert"),
      tone: "text-red-700",
      filter: "alert",
      urgent: (count((d) => d.status === "alert") ?? 0) > 0,
      hint: "Call these patients today",
    },
    {
      label: "New reports",
      value: newReports.data?.length,
      tone: "text-foreground",
      hint: "Unread, in English",
    },
    {
      label: "Needs follow-up",
      value: count((d) => d.status === "needs_followup"),
      tone: "text-amber-700",
      filter: "needs_followup",
      hint: "Did not understand the card",
    },
    {
      label: "Active patients",
      value: count((d) => d.status !== "draft" && d.status !== "closed"),
      tone: "text-foreground",
      hint: "Recovering at home",
    },
  ];
  const now = new Date();
  const today = new Intl.DateTimeFormat("en-IN", {
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(now);
  const greeting =
    now.getHours() < 12
      ? "Good morning"
      : now.getHours() < 17
        ? "Good afternoon"
        : "Good evening";
  // Greet by title and surname, as the ward does ("Dr. Priya Raman" -> "Dr. Raman").
  const fullName = me.data?.name || "Doctor";
  const title =
    me.data?.title ?? (me.data?.role === "doctor" || !me.data ? "Dr." : "");
  const surname =
    fullName
      .replace(/^(Dr|Sr|Mr|Ms|Mrs)\.?\s+/i, "")
      .trim()
      .split(/\s+/)
      .at(-1) ?? "";
  const doctorName = [title, surname].filter(Boolean).join(" ");
  const alertsOpen = count((d) => d.status === "alert") ?? 0;

  return (
    <div className="flex flex-1 flex-col gap-6 sm:gap-7">
      <header className="pt-1">
        <p className="text-[13px] font-medium text-foreground/55">{today}</p>
        <h1 className="mt-1.5 font-display text-[34px] leading-[1.08] font-medium tracking-[-0.02em] sm:text-[48px]">
          {greeting}, <span className="text-foreground/35">{doctorName}</span>
        </h1>
        <p className="mt-2 text-[16px] text-foreground/70">
          {alertsOpen ? (
            <span className="inline-flex items-center gap-2 font-medium text-red-700">
              <span className="relative flex size-2" aria-hidden>
                <span className="absolute inline-flex size-full animate-ping rounded-full bg-red-500 opacity-60" />
                <span className="relative inline-flex size-2 rounded-full bg-red-600" />
              </span>
              {alertsOpen} alert{alertsOpen === 1 ? "" : "s"} need
              {alertsOpen === 1 ? "s" : ""} you today.
            </span>
          ) : (
            "No open alerts. Your patients are doing fine."
          )}
        </p>
      </header>

      {views.length > 1 && (
        <div
          role="group"
          aria-label="Whose patients"
          className="-mb-2 flex max-w-full gap-1.5 overflow-x-auto"
        >
          {views.map((v, i) => {
            const on = (view ?? views[0]) === v;
            return (
              <button
                key={v}
                type="button"
                aria-pressed={on}
                onClick={() => setPicked(i === 0 ? null : v)}
                className={cn(
                  "h-10 shrink-0 rounded-full px-4 text-[14px] font-semibold transition-colors",
                  on
                    ? "bg-[oklch(0.24_0.04_168)] text-white"
                    : "bg-white/80 text-foreground/70 hover:bg-white",
                )}
              >
                {VIEW_LABEL[v]}
              </button>
            );
          })}
        </div>
      )}

      <StatTiles tiles={tiles} active={filter} onPick={setFilter} />

      <div className="grid flex-1 items-stretch gap-6 xl:grid-cols-[minmax(0,1fr)_24rem] 2xl:grid-cols-[minmax(0,1fr)_28rem]">
        <div className="flex flex-col xl:order-last">
          <NewReports />
        </div>

        <section
          aria-labelledby="patients-title"
          className="@container flex flex-col overflow-hidden rounded-[22px] bg-white shadow-[0_1px_2px_rgb(0_0_0/0.04)]"
        >
          <div className="flex flex-col gap-3 px-4 pt-5 pb-3 sm:flex-row sm:items-center sm:px-5">
            <h2
              id="patients-title"
              className="text-[18px] leading-tight font-semibold tracking-tight"
            >
              All patients
              {all && (
                <span className="ml-2 rounded-full bg-black/[0.05] px-2 py-0.5 align-middle text-[13px] font-medium text-foreground/70 tabular-nums">
                  {all.length}
                </span>
              )}
            </h2>
            <div className="flex items-center gap-1.5 sm:ml-auto">
              <div className="relative min-w-0 flex-1 sm:w-64 sm:flex-none">
                <Search
                  className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
                  aria-hidden
                />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search by name or UHID"
                  aria-label="Search patients by name or UHID"
                  className="h-11 w-full rounded-full border border-transparent bg-[oklch(0.965_0.004_90)] pr-3 pl-9 text-[15px] sm:h-10 sm:text-[14px] outline-none placeholder:text-muted-foreground focus-visible:border-primary/50 focus-visible:ring-[3px] focus-visible:ring-ring/20"
                />
              </div>
              <FieldMic
                size="sm"
                label="Say a patient's name to search"
                onValue={(v) => setSearch(v.replace(/[.!?]+$/, ""))}
              />
            </div>
          </div>
          <div className="px-4 pb-3 sm:px-5">
            <div
              role="group"
              aria-label="Filter by status"
              className="flex max-w-full gap-1.5 overflow-x-auto"
            >
              {FILTERS.map((f) => (
                <button
                  key={f.value}
                  type="button"
                  aria-pressed={filter === f.value}
                  onClick={() => setFilter(f.value)}
                  className={cn(
                    "inline-flex shrink-0 items-center rounded-full px-4 py-2 text-[14px] font-medium transition-colors sm:text-[13.5px]",
                    filter === f.value
                      ? "bg-foreground text-background"
                      : "bg-[oklch(0.965_0.004_90)] text-foreground/70 hover:text-foreground",
                  )}
                >
                  {f.label}
                  {f.value !== "all" && all && (
                    <span
                      aria-hidden
                      className={cn(
                        "ml-1.5 inline-flex min-w-5 justify-center rounded-full px-1.5 text-[12px] tabular-nums",
                        filter === f.value ? "bg-white/20" : "bg-black/[0.06]",
                      )}
                    >
                      {all.filter((d) => d.status === f.value).length}
                    </span>
                  )}
                </button>
              ))}
            </div>
          </div>

          <div className="hidden grid-cols-[2.75rem_minmax(0,1.2fr)_minmax(0,1.3fr)_9rem_minmax(12rem,auto)] gap-x-4 border-y border-black/[0.06] px-5 py-2.5 text-[12.5px] font-medium text-foreground/60 @xl:grid">
            <span className="col-span-2">Patient</span>
            <span>Procedure</span>
            <span>Status</span>
            <span className="text-right">Actions</span>
          </div>

          {discharges.isPending && (
            <div
              role="status"
              aria-label="Loading patients"
              className="flex flex-col gap-2 p-5"
            >
              <Skeleton className="h-14" />
              <Skeleton className="h-14" />
              <Skeleton className="h-14" />
            </div>
          )}
          {discharges.isError && (
            <p className="p-5 text-[15px] text-destructive">
              Could not load patients.
            </p>
          )}
          {discharges.data?.length === 0 && (
            <p className="px-5 py-12 text-center text-[15px] text-muted-foreground">
              No patients match.
            </p>
          )}
          <ul className="divide-y divide-black/[0.07]" aria-label="Patients">
            {[...(discharges.data ?? [])]
              .sort(
                (a, b) =>
                  Number(b.status === "alert") - Number(a.status === "alert"),
              )
              .map((d) => {
                const lang = isLang(d.language)
                  ? LANGUAGES[d.language].label
                  : d.language;
                return (
                  <li
                    key={d.id}
                    className={cn(
                      "relative px-4 py-4 transition-colors sm:px-5 @xl:py-3.5",
                      d.status === "alert"
                        ? "bg-red-50 shadow-[inset_0_0_0_1px_rgb(252_165_165)] hover:bg-red-100/70"
                        : openLinks === d.id
                          ? "bg-[oklch(0.975_0.012_150)]"
                          : "hover:bg-black/[0.015]",
                    )}
                  >
                    {d.status === "alert" && (
                      <span
                        aria-hidden
                        className="absolute inset-y-0 left-0 w-1.5 bg-red-600"
                      />
                    )}
                    <div className="grid grid-cols-[2.75rem_minmax(0,1fr)] items-center gap-x-3 gap-y-2.5 @xl:grid-cols-[2.75rem_minmax(0,1.2fr)_minmax(0,1.3fr)_9rem_minmax(12rem,auto)] @xl:gap-x-4">
                      <span
                        className={cn(
                          "row-span-3 flex size-11 shrink-0 items-center justify-center self-start rounded-2xl font-display text-[18px] @xl:row-span-1 @xl:self-center",
                          d.status === "alert"
                            ? "bg-red-600 text-white"
                            : d.status === "draft"
                              ? "bg-black/[0.05] text-foreground/60"
                              : "bg-[oklch(0.93_0.03_150)] text-primary",
                        )}
                        aria-hidden
                      >
                        {initials(d.patient_name)}
                      </span>
                      <div className="min-w-0">
                        <p
                          className={cn(
                            "truncate text-[16px] font-semibold",
                            d.status === "alert" && "text-red-700",
                          )}
                        >
                          <Link
                            to={
                              d.status === "draft"
                                ? `/doctor/discharge/new?draft=${d.id}`
                                : `/doctor/patients/${d.id}`
                            }
                            className="underline-offset-4 hover:underline"
                          >
                            {d.patient_name}
                          </Link>
                          {d.age != null && (
                            <span className="ml-2 text-[14px] font-normal text-foreground/60 tabular-nums">
                              {d.age}
                            </span>
                          )}
                        </p>
                        <p className="mt-0.5 truncate text-[14px] text-foreground/70 @xl:hidden">
                          {d.template_name}
                        </p>
                        {(d.uhid || d.ward) && (
                          <p className="mt-0.5 truncate text-[12.5px] text-foreground/55 tabular-nums">
                            {[
                              d.uhid,
                              d.ward?.split(",")[0],
                              d.bed && `Bed ${d.bed}`,
                              view && view !== "mine" ? d.consultant : null,
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </p>
                        )}
                      </div>
                      <div className="col-start-2 flex min-w-0 flex-col gap-1.5 @xl:col-start-auto">
                        <p className="hidden truncate text-[15px] @xl:block">
                          {d.template_name}
                        </p>
                        <div className="flex flex-wrap items-center gap-1.5 text-[12.5px] font-medium">
                          <span className="rounded-md bg-black/[0.05] px-2 py-0.5 text-foreground/75 tabular-nums">
                            Day {d.recovery_day}
                          </span>
                          <span
                            lang={d.language}
                            className="rounded-md bg-black/[0.05] px-2 py-0.5 text-foreground/75"
                          >
                            {lang}
                          </span>
                          <span className="@xl:hidden">
                            <StatusBadge status={d.status} />
                          </span>
                        </div>
                      </div>
                      <div className="hidden flex-col items-start gap-1 @xl:flex">
                        <StatusBadge status={d.status} />
                        {d.status === "draft" && (
                          <span className="text-[12.5px] text-foreground/60">
                            Not sent yet
                          </span>
                        )}
                        {d.card_unheard && (
                          <span
                            title="Nobody has played the care card's voice note yet. Consider a call."
                            className="inline-flex items-center gap-1 text-[12.5px] font-medium whitespace-nowrap text-amber-800"
                          >
                            <HeadphoneOff className="size-3.5" aria-hidden />{" "}
                            Card not heard
                          </span>
                        )}
                      </div>
                      {d.ready_to_close && (
                        <span className="col-start-2 inline-flex flex-wrap items-center gap-2 text-[13px] font-medium text-foreground/75 @xl:col-span-full">
                          <CalendarCheck
                            className="size-3.5 text-primary"
                            aria-hidden
                          />{" "}
                          Past the follow-up visit, nothing open.
                          {!isDoctor(me.data) ? null : confirmClose === d.id ? (
                            <>
                              <button
                                type="button"
                                className="h-9 rounded-full bg-foreground px-3.5 text-[13.5px] font-semibold text-background"
                                onClick={() => close(d.id)}
                              >
                                Yes, close it
                              </button>
                              <button
                                type="button"
                                className="h-9 rounded-full px-3 text-[13.5px] ring-1 ring-black/10"
                                onClick={() => setConfirmClose(null)}
                              >
                                Not yet
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              className="h-9 rounded-full px-3.5 text-[13.5px] font-semibold text-primary ring-1 ring-primary/30 hover:bg-primary/5"
                              onClick={() => setConfirmClose(d.id)}
                            >
                              Close care episode
                            </button>
                          )}
                        </span>
                      )}
                      {d.can_remove && isDoctor(me.data) && (
                        <div className="col-start-2 @xl:col-span-full">
                          <RemovePatient dischargeId={d.id} name={d.patient_name} />
                        </div>
                      )}
                      {d.card_unheard && (
                        <span className="col-start-2 inline-flex items-center gap-1 text-[13px] font-medium text-amber-800 @xl:hidden">
                          <HeadphoneOff className="size-3.5" aria-hidden /> Card
                          not heard
                        </span>
                      )}
                      <div className="col-start-2 flex flex-wrap items-center gap-2 @xl:col-start-auto @xl:justify-end">
                          {d.status === "draft" && (
                            <Link
                              to={`/doctor/discharge/new?draft=${d.id}`}
                              aria-label={`Continue the draft for ${d.patient_name}`}
                              className="inline-flex h-10 items-center gap-1.5 rounded-full bg-primary px-4 text-[14px] font-semibold whitespace-nowrap text-primary-foreground hover:bg-primary/90 @xl:h-9 @xl:text-[13.5px]"
                            >
                              Continue draft
                            </Link>
                          )}
                          {d.status === "draft" && (
                            <DeleteDraft dischargeId={d.id} name={d.patient_name} />
                          )}
                          {d.latest_report_id && (
                            <Link
                              to={`/doctor/reports/${d.latest_report_id}`}
                              className={cn(
                                "inline-flex h-10 items-center gap-1.5 rounded-full px-4 text-[14px] font-semibold whitespace-nowrap transition-colors @xl:h-9 @xl:text-[13.5px]",
                                d.new_reports > 0 || d.status === "alert"
                                  ? d.latest_report_type === "alert" ||
                                    d.status === "alert"
                                    ? "bg-red-600 text-white shadow-[0_6px_16px_-8px_rgb(220_38_38/0.8)] hover:bg-red-700"
                                    : "bg-[oklch(0.86_0.1_80)] text-[oklch(0.3_0.05_70)] hover:brightness-95"
                                  : "text-foreground/75 ring-1 ring-black/10 hover:bg-black/[0.04] hover:text-foreground",
                              )}
                            >
                              {d.new_reports > 0
                                ? `${d.new_reports} new report${d.new_reports > 1 ? "s" : ""}`
                                : d.status === "alert"
                                  ? "Open alert"
                                  : "Last report"}
                            </Link>
                          )}
                          {d.status !== "draft" && (
                            <button
                              type="button"
                              className={cn(
                                "inline-flex h-10 items-center gap-1.5 rounded-full px-3.5 text-[14px] font-medium transition-colors @xl:h-9 @xl:text-[13.5px]",
                                openLinks === d.id
                                  ? "bg-foreground text-background"
                                  : "text-foreground/75 ring-1 ring-black/10 hover:bg-black/[0.04] hover:text-foreground",
                              )}
                              aria-expanded={openLinks === d.id}
                              onClick={() =>
                                setOpenLinks(openLinks === d.id ? null : d.id)
                              }
                            >
                              <Link2 className="size-4" aria-hidden /> Links
                              <ChevronDown
                                className={cn(
                                  "size-4 transition-transform",
                                  openLinks === d.id && "rotate-180",
                                )}
                                aria-hidden
                              />
                            </button>
                          )}
                      </div>
                    </div>
                    {openLinks === d.id && (
                      <div className="mt-3.5 @xl:ml-[3.75rem]">
                        <PatientLinks dischargeId={d.id} />
                      </div>
                    )}
                  </li>
                );
              })}
          </ul>
          {discharges.data && all && (
            <p className="mt-auto flex items-center justify-between gap-3 border-t border-black/[0.07] px-4 py-3 text-[13px] text-muted-foreground sm:px-5">
              <span className="tabular-nums">
                Showing {discharges.data.length} of {all.length}
              </span>
              <span className="hidden sm:inline">
                Tap a name for the full record
              </span>
            </p>
          )}
        </section>
      </div>
    </div>
  );
}
