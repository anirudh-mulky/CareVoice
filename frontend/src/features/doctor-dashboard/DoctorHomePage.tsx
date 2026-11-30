import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { FieldMic } from "@/shared/FieldMic";
import { CheckCircle2, ChevronRight, HeadphoneOff, Link2, Mic, Search, UserRound } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { PatientLinks } from "@/features/discharge/PatientLinks";
import { listReports } from "@/features/reports/api";
import { ReportTypeBadge } from "@/features/reports/ReportTypeBadge";
import { LANGUAGES, isLang } from "@/shared/languages";
import { cn } from "@/shared/lib/utils";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { Skeleton } from "@/shared/ui/skeleton";
import { Waveform } from "@/shared/Waveform";
import { type DischargeFilter, listDischarges } from "./api";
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
};

/** Numbers at a glance in one strip; the ones tied to a status filter the patient list. */
function StatTiles({ tiles, active, onPick }: { tiles: Tile[]; active: DischargeFilter; onPick: (f: DischargeFilter) => void }) {
  return (
    <div className="panel grid grid-cols-2 overflow-hidden rounded-2xl lg:grid-cols-4">
      {tiles.map(({ label, value, tone, filter }, i) => {
        const body = (
          <>
            <span className={cn("block font-display text-[34px] leading-none font-medium tracking-tight tabular-nums", tone)}>
              {value ?? "–"}
            </span>
            <span className="mt-2 block text-[14px] leading-tight font-medium text-foreground/70">{label}</span>
          </>
        );
        const base = cn(
          "flex flex-col items-start border-black/[0.07] px-5 py-4 text-left",
          i % 2 === 1 && "border-l",
          i >= 2 && "border-t lg:border-t-0",
          i === 2 && "lg:border-l",
        );
        return filter ? (
          <button
            key={label}
            type="button"
            aria-label={`Show ${label.toLowerCase()} (${value ?? 0})`}
            onClick={() => onPick(active === filter ? "all" : filter)}
            className={cn(base, "transition-colors hover:bg-muted", active === filter && "ring-2 ring-primary ring-inset")}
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
  const minutes = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60_000));
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  return hours < 24 ? `${hours}h ago` : `${Math.round(hours / 24)}d ago`;
}

function NewReports() {
  const reports = useQuery({ queryKey: ["reports", "new"], queryFn: () => listReports("new"), refetchInterval: REFRESH_MS });
  const count = reports.data?.length ?? 0;
  return (
    <section aria-labelledby="inbox-title" className="panel overflow-hidden rounded-2xl 2xl:sticky 2xl:top-10">
      <div className="flex items-center justify-between gap-3 px-5 pt-4 pb-3">
        <h2 id="inbox-title" className="text-[17px] font-semibold tracking-tight">
          Needs attention
        </h2>
        {count > 0 && (
          <span className="rounded-full bg-foreground px-2.5 text-[12.5px] leading-6 font-semibold text-background tabular-nums">
            {count} new
          </span>
        )}
      </div>
      {reports.isPending && (
        <div className="flex flex-col gap-2 px-5 pb-5" aria-hidden>
          <Skeleton className="h-16" />
          <Skeleton className="h-16" />
        </div>
      )}
      {reports.data && count === 0 && (
        <p className="flex items-center gap-2 px-5 pb-6 text-[15px] text-muted-foreground">
          <CheckCircle2 className="size-4 shrink-0 text-emerald-600" aria-hidden /> All caught up. New symptom reports
          appear here.
        </p>
      )}
      {count > 0 && (
        <ul className="border-t border-black/[0.07]" aria-label="New reports">
          {reports.data?.map((r) => (
            <li key={r.id} className="border-b border-black/[0.07] last:border-b-0">
              <Link
                to={`/doctor/reports/${r.id}`}
                className={cn(
                  "group relative flex items-start gap-3 py-4 pr-4 pl-5 transition-colors hover:bg-black/[0.025]",
                  r.type === "alert" && "bg-red-50/70 hover:bg-red-50",
                )}
              >
                <span
                  className={cn(
                    "absolute inset-y-0 left-0 w-1",
                    r.type === "alert" ? "bg-red-600" : r.type === "minor" ? "bg-amber-400" : "bg-sky-500",
                  )}
                  aria-hidden
                />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-[15px] font-semibold">{r.patient_name}</p>
                    <ReportTypeBadge type={r.type} />
                    {r.reported_by === "carer" && (
                      <Badge variant="outline">
                        <UserRound aria-hidden /> Carer
                      </Badge>
                    )}
                  </div>
                  <p className="mt-1.5 line-clamp-2 text-[14px] leading-[1.45] text-foreground/80">{r.summary_en}</p>
                  <p className="mt-1.5 text-[12.5px] text-muted-foreground tabular-nums">
                    Day {r.recovery_day ?? "?"} after discharge · {timeAgo(r.created_at)}
                  </p>
                </div>
                <ChevronRight className="mt-1 size-4 shrink-0 text-muted-foreground group-hover:text-foreground" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Doctor dashboard: numbers at a glance, what needs attention, and every patient. */
export function DoctorHomePage() {
  const [filter, setFilter] = useState<DischargeFilter>("all");
  const [search, setSearch] = useState("");
  const discharges = useQuery({
    queryKey: ["discharges", filter, search.trim()],
    queryFn: () => listDischarges(filter, search),
    refetchInterval: REFRESH_MS,
    placeholderData: keepPreviousData,
  });
  // Unfiltered list for the tiles (the same query as the default list, so usually cached).
  const everyone = useQuery({
    queryKey: ["discharges", "all", ""],
    queryFn: () => listDischarges("all", ""),
    refetchInterval: REFRESH_MS,
  });
  const newReports = useQuery({ queryKey: ["reports", "new"], queryFn: () => listReports("new"), refetchInterval: REFRESH_MS });
  const [openLinks, setOpenLinks] = useState<string | null>(null);

  const all = everyone.data;
  const count = (pred: (d: NonNullable<typeof all>[number]) => boolean) => all?.filter(pred).length;
  const tiles: Tile[] = [
    { label: "Alerts", value: count((d) => d.status === "alert"), tone: "text-red-700", filter: "alert" },
    { label: "New reports", value: newReports.data?.length, tone: "text-foreground" },
    {
      label: "Needs follow-up",
      value: count((d) => d.status === "needs_followup"),
      tone: "text-amber-700",
      filter: "needs_followup",
    },
    {
      label: "Active patients",
      value: count((d) => d.status !== "draft" && d.status !== "closed"),
      tone: "text-foreground",
    },
  ];
  const now = new Date();
  const today = new Intl.DateTimeFormat("en-IN", { weekday: "long", day: "numeric", month: "long" }).format(now);
  const greeting = now.getHours() < 12 ? "Good morning" : now.getHours() < 17 ? "Good afternoon" : "Good evening";
  const alertsOpen = count((d) => d.status === "alert") ?? 0;

  return (
    <div className="flex flex-col gap-8">
      <section className="glass relative overflow-hidden rounded-3xl px-6 py-7 sm:px-8">
        <img
          src="/images/ward-light.webp"
          alt=""
          aria-hidden
          decoding="async"
          className="pointer-events-none absolute inset-0 size-full object-cover opacity-90"
        />
        {/* Keeps the greeting readable over the photograph. */}
        <div aria-hidden className="absolute inset-0 bg-gradient-to-r from-white/85 via-white/55 to-white/0" />
        <div className="relative flex flex-wrap items-end justify-between gap-6">
          <div>
            <p className="eyebrow">{today}</p>
            <h1 className="mt-1 font-display text-4xl font-medium tracking-tight sm:text-[44px]">Patients</h1>
            <p className="mt-2 max-w-md text-[16px] text-foreground/75">
              {greeting}, Dr. Priya.{" "}
              {alertsOpen ? (
                <span className="font-medium text-red-700">
                  {alertsOpen} alert{alertsOpen === 1 ? "" : "s"} need{alertsOpen === 1 ? "s" : ""} you today.
                </span>
              ) : (
                "No open alerts."
              )}
            </p>
          </div>
          <div className="flex items-center gap-4">
            <Waveform bars={10} className="hidden h-10 text-primary/50 sm:flex" />
            <Button asChild size="lg" className="min-h-12 rounded-full px-6 text-[15px]">
              <Link to="/doctor/discharge/new">
                <Mic /> New discharge
              </Link>
            </Button>
          </div>
        </div>
      </section>

      <StatTiles tiles={tiles} active={filter} onPick={setFilter} />

      <div className="grid items-start gap-6 2xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="2xl:order-last">
          <NewReports />
        </div>

        <section aria-labelledby="patients-title" className="panel @container overflow-hidden rounded-2xl">
          <div className="flex flex-col gap-3 px-5 pt-4 pb-3 sm:flex-row sm:items-center">
            <h2 id="patients-title" className="text-[17px] font-semibold tracking-tight">
              All patients
              {all && <span className="ml-2 font-normal text-muted-foreground tabular-nums">{all.length}</span>}
            </h2>
            <div className="flex items-center gap-1.5 sm:ml-auto">
            <div className="relative min-w-0 flex-1 sm:w-64 sm:flex-none">
              <Search className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by name"
                aria-label="Search patients by name"
                className="h-9 w-full rounded-full border border-black/10 bg-white pr-3 pl-9 text-[14px] outline-none placeholder:text-muted-foreground focus-visible:border-primary/50 focus-visible:ring-[3px] focus-visible:ring-ring/20"
              />
            </div>
            <FieldMic size="sm" label="Say a patient's name to search" onValue={(v) => setSearch(v.replace(/[.!?]+$/, ""))} />
            </div>
          </div>
          <div className="px-5 pb-3">
            <div
              role="group"
              aria-label="Filter by status"
              className="inline-flex max-w-full gap-0.5 overflow-x-auto rounded-full bg-black/[0.045] p-1"
            >
              {FILTERS.map((f) => (
                <button
                  key={f.value}
                  type="button"
                  aria-pressed={filter === f.value}
                  onClick={() => setFilter(f.value)}
                  className={cn(
                    "shrink-0 rounded-full px-3.5 py-1.5 text-[13.5px] font-medium transition-colors",
                    filter === f.value
                      ? "bg-white text-foreground shadow-[0_1px_2px_rgb(0_0_0/0.1),0_0_0_1px_rgb(0_0_0/0.04)]"
                      : "text-foreground/70 hover:text-foreground",
                  )}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          <div className="eyebrow hidden grid-cols-[minmax(0,1.3fr)_minmax(0,1.3fr)_10rem_12rem] gap-4 border-y border-black/[0.07] bg-black/[0.02] px-5 py-2.5 @2xl:grid">
            <span>Patient</span>
            <span>Procedure</span>
            <span>Status</span>
            <span className="text-right">Actions</span>
          </div>

          {discharges.isPending && (
            <div role="status" aria-label="Loading patients" className="flex flex-col gap-2 p-5">
              <Skeleton className="h-14" />
              <Skeleton className="h-14" />
              <Skeleton className="h-14" />
            </div>
          )}
          {discharges.isError && <p className="p-5 text-[15px] text-destructive">Could not load patients.</p>}
          {discharges.data?.length === 0 && (
            <p className="px-5 py-12 text-center text-[15px] text-muted-foreground">No patients match.</p>
          )}
          <ul className="divide-y divide-black/[0.07]" aria-label="Patients">
            {discharges.data?.map((d) => {
              const lang = isLang(d.language) ? LANGUAGES[d.language].label : d.language;
              return (
                <li key={d.id} className="px-5 py-3.5 transition-colors hover:bg-black/[0.02]">
                  <div className="grid items-center gap-x-4 gap-y-2.5 @sm:grid-cols-2 @2xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1.3fr)_10rem_12rem]">
                    <div className="flex min-w-0 items-center gap-3">
                      <span
                        className={cn(
                          "flex size-9 shrink-0 items-center justify-center rounded-full text-[13px] font-semibold",
                          d.status === "alert" ? "bg-red-100 text-red-800" : "bg-secondary text-secondary-foreground",
                        )}
                        aria-hidden
                      >
                        {initials(d.patient_name)}
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-[15px] font-semibold">
                          {d.status === "draft" ? (
                            d.patient_name
                          ) : (
                            <Link to={`/doctor/patients/${d.id}`} className="underline-offset-4 hover:underline">
                              {d.patient_name}
                            </Link>
                          )}
                        </p>
                        {d.age != null && <p className="text-[13px] text-muted-foreground tabular-nums">{d.age} years</p>}
                      </div>
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-[14.5px] text-foreground">{d.template_name}</p>
                      <p className="text-[13px] whitespace-nowrap text-muted-foreground tabular-nums">
                        Day {d.recovery_day} · <span lang={d.language}>{lang}</span>
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <StatusBadge status={d.status} />
                      {d.status === "draft" && <Badge variant="outline">Not sent</Badge>}
                      {d.card_unheard && (
                        <span
                          title="Nobody has played the care card's voice note yet. Consider a call."
                          className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[12px] font-medium whitespace-nowrap text-amber-900 ring-1 ring-amber-200 ring-inset"
                        >
                          <HeadphoneOff className="size-3" aria-hidden /> Card not heard
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 @sm:justify-end">
                      {d.latest_report_id && (
                        <Link
                          to={`/doctor/reports/${d.latest_report_id}`}
                          className={cn(
                            "inline-flex h-8 items-center rounded-full px-3 text-[13.5px] font-semibold whitespace-nowrap transition-colors",
                            d.new_reports > 0
                              ? d.latest_report_type === "alert"
                                ? "bg-red-600 text-white hover:bg-red-700"
                                : "bg-amber-100 text-amber-950 ring-1 ring-amber-300 ring-inset hover:bg-amber-200"
                              : "text-foreground/75 hover:bg-black/5 hover:text-foreground",
                          )}
                        >
                          {d.new_reports > 0 ? `${d.new_reports} new report${d.new_reports > 1 ? "s" : ""}` : "Last report"}
                        </Link>
                      )}
                      {d.status !== "draft" && (
                        <Button
                          variant="ghost"
                          size="sm"
                          className="rounded-full text-[13.5px] text-foreground/75"
                          aria-expanded={openLinks === d.id}
                          onClick={() => setOpenLinks(openLinks === d.id ? null : d.id)}
                        >
                          <Link2 aria-hidden /> Links
                        </Button>
                      )}
                    </div>
                  </div>
                  {openLinks === d.id && (
                    <div className="mt-3">
                      <PatientLinks dischargeId={d.id} />
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      </div>
    </div>
  );
}
