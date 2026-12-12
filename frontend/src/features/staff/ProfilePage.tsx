import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BadgeCheck,
  Building2,
  IdCard,
  KeyRound,
  LogOut,
  Loader2,
  Mail,
  MapPin,
  Phone,
  Search,
  ShieldAlert,
  ShieldCheck,
  Siren,
  Users,
} from "lucide-react";
import { type FormEvent, type ReactNode, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ApiError } from "@/shared/api/client";
import { staffLogout } from "@/shared/auth";
import { cn } from "@/shared/lib/utils";
import { toast } from "@/shared/toast";
import { Button } from "@/shared/ui/button";
import { PageSkeleton } from "@/shared/ui/skeleton";
import {
  type Branch,
  changePassword,
  getDirectory,
  getProfile,
  type Person,
  type Profile,
  type Team,
} from "./api";

const card =
  "rounded-3xl bg-white/90 p-5 shadow-[0_1px_2px_rgb(0_0_0/0.04),0_12px_32px_-20px_rgb(0_0_0/0.18)] ring-1 ring-black/5 sm:p-6";
const input =
  "h-11 w-full rounded-xl border border-black/10 bg-white px-3 text-[15px] outline-none focus-visible:border-primary/60 focus-visible:ring-4 focus-visible:ring-primary/12";
const date = new Intl.DateTimeFormat("en-IN", {
  day: "numeric",
  month: "short",
  year: "numeric",
});

type Tab = "me" | "team" | "branch" | "directory";
const TABS: { value: Tab; label: string }[] = [
  { value: "me", label: "My record" },
  { value: "team", label: "My team" },
  { value: "branch", label: "Hospital" },
  { value: "directory", label: "Directory" },
];

function initials(name: string) {
  return (
    name
      .replace(/^(Dr|Sr|Mr|Ms|Mrs)\.?\s+/i, "")
      .split(/\s+/)
      .map((w) => w[0])
      .slice(0, 2)
      .join("")
      .toUpperCase() || "?"
  );
}

/** /doctor/me: who you are at the hospital, where you work, who you work with, and how to
 *  reach them. Everything here comes from the hospital's own records; nothing is editable
 *  except your password (your admin changes the rest). */
export function ProfilePage() {
  const profile = useQuery({ queryKey: ["org", "me"], queryFn: getProfile });
  const [tab, setTab] = useState<Tab>("me");
  if (profile.isPending)
    return <PageSkeleton label="Loading your profile" blocks={3} />;
  if (!profile.data)
    return <p className="text-destructive">Could not load your profile.</p>;
  const p = profile.data;
  return (
    <div className="flex flex-col gap-6">
      <Header p={p} />
      <div
        role="tablist"
        aria-label="Profile sections"
        className="flex max-w-full gap-1.5 overflow-x-auto"
      >
        {TABS.map((t) => (
          <button
            key={t.value}
            role="tab"
            type="button"
            aria-selected={tab === t.value}
            onClick={() => setTab(t.value)}
            className={cn(
              "h-10 shrink-0 rounded-full px-4 text-[14px] font-semibold transition-colors",
              tab === t.value
                ? "bg-[oklch(0.24_0.04_168)] text-white"
                : "bg-white/80 text-foreground/70 hover:bg-white",
            )}
          >
            {t.label}
          </button>
        ))}
      </div>
      {tab === "me" && <MyRecord p={p} />}
      {tab === "team" && <MyTeam p={p} />}
      {tab === "branch" && <Hospital p={p} />}
      {tab === "directory" && <Directory p={p} />}
    </div>
  );
}

function Header({ p }: { p: Profile }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const primary = p.me.assignments[0];
  const verified = p.me.registration_verified_at;
  return (
    <section
      className={cn(card, "flex flex-col gap-4 sm:flex-row sm:items-center")}
    >
      <span
        aria-hidden
        className="grid size-20 shrink-0 place-items-center rounded-full bg-[oklch(0.24_0.04_168)] font-display text-[30px] text-[oklch(0.86_0.1_80)]"
      >
        {initials(p.me.name)}
      </span>
      <div className="min-w-0 flex-1">
        <h1 className="font-display text-[32px] leading-[1.08] font-medium tracking-[-0.02em] sm:text-[40px]">
          {p.me.name}
        </h1>
        <p className="mt-1 text-[16px] text-foreground/75">
          {[p.me.designation_label, primary?.ward ?? primary?.department]
            .filter(Boolean)
            .join(", ")}
          {primary?.branch ? ` · ${primary.branch}` : ` · ${p.hospital}`}
        </p>
        <div className="mt-2.5 flex flex-wrap gap-1.5 text-[12.5px] font-semibold">
          {p.me.employee_id && (
            <span className="inline-flex items-center gap-1 rounded-full bg-black/[0.05] px-2.5 py-1 text-foreground/80 tabular-nums">
              <IdCard className="size-3.5" aria-hidden /> {p.me.employee_id}
            </span>
          )}
          {p.me.registration_no &&
            (verified ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-emerald-800 ring-1 ring-emerald-200">
                <ShieldCheck className="size-3.5" aria-hidden /> Registration
                checked
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-1 text-amber-900 ring-1 ring-amber-200">
                <ShieldAlert className="size-3.5" aria-hidden /> Registration
                not checked yet
              </span>
            ))}
          <span className="inline-flex items-center gap-1 rounded-full bg-black/[0.05] px-2.5 py-1 text-foreground/80">
            Joined {date.format(new Date(p.joined_at))}
          </span>
        </div>
      </div>
      <Button
        variant="outline"
        className="self-start sm:self-center"
        onClick={() => {
          void staffLogout()
            .catch(() => undefined)
            .finally(() => {
              queryClient.clear();
              navigate("/login?role=doctor");
            });
        }}
      >
        <LogOut aria-hidden /> Sign out
      </Button>
    </section>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-0.5 py-2.5 sm:grid-cols-[13rem_1fr] sm:gap-4">
      <dt className="text-[14px] text-foreground/60">{label}</dt>
      <dd className="min-w-0 text-[15px] font-medium break-words">
        {children ?? "—"}
      </dd>
    </div>
  );
}

function MyRecord({ p }: { p: Profile }) {
  const m = p.me;
  return (
    <div className="grid gap-6 xl:grid-cols-2">
      <section className={card} aria-labelledby="rec-personal">
        <h2 id="rec-personal" className="text-[18px] font-semibold">
          Personal and contact
        </h2>
        <dl className="mt-2 divide-y divide-black/5">
          <Row label="Full name">{m.name}</Row>
          <Row label="Employee ID">{m.employee_id}</Row>
          <Row label="Work email">
            {m.email && (
              <a
                href={`mailto:${m.email}`}
                className="underline-offset-4 hover:underline"
              >
                {m.email}
              </a>
            )}
          </Row>
          <Row label="Mobile">
            {m.phone && (
              <a
                href={`tel:${m.phone.replace(/\s/g, "")}`}
                className="tabular-nums underline-offset-4 hover:underline"
              >
                {m.phone}
              </a>
            )}
          </Row>
          <Row label="Designation">{m.designation_label}</Row>
          <Row label="Account">{m.active ? "Active" : "Switched off"}</Row>
        </dl>
      </section>

      <section className={card} aria-labelledby="rec-clinical">
        <h2 id="rec-clinical" className="text-[18px] font-semibold">
          Qualifications and registration
        </h2>
        <dl className="mt-2 divide-y divide-black/5">
          <Row label="Qualifications">{m.qualifications}</Row>
          <Row label="Specialty">{p.specialty}</Row>
          <Row label="Council">{m.council}</Row>
          <Row label="Registration number">
            {m.registration_no &&
              `${m.registration_no}${m.registration_year ? ` (${m.registration_year})` : ""}`}
          </Row>
          <Row label="Checked on the register">
            {m.registration_no ? (
              m.registration_verified_at ? (
                <span className="inline-flex items-center gap-1.5 text-emerald-800">
                  <BadgeCheck className="size-4" aria-hidden />
                  {date.format(new Date(m.registration_verified_at))} by{" "}
                  {m.registration_verified_by}
                </span>
              ) : (
                <span className="text-amber-800">
                  Not yet. Until it is, you can read your patients but not send
                  a discharge.
                </span>
              )
            ) : (
              "Not needed for this role"
            )}
          </Row>
          <Row label="ABDM professional ID (HPR)">{p.hpr_id}</Row>
        </dl>
      </section>

      <section className={card} aria-labelledby="rec-where">
        <h2 id="rec-where" className="text-[18px] font-semibold">
          Where I work
        </h2>
        <ul className="mt-3 flex flex-col gap-2.5">
          {m.assignments.map((a, i) => (
            <li key={i} className="rounded-2xl bg-black/[0.03] px-4 py-3">
              <p className="text-[15px] font-semibold">
                {a.designation_label}
                {a.ward
                  ? `, ${a.ward}`
                  : a.department
                    ? `, ${a.department}`
                    : ""}
                {a.is_primary && (
                  <span className="ml-2 rounded-full bg-[oklch(0.93_0.03_150)] px-2 py-0.5 text-[11.5px] font-semibold text-primary">
                    Primary
                  </span>
                )}
              </p>
              <p className="text-[14px] text-foreground/70">
                {a.branch || p.hospital}
                {a.note && ` · ${a.note}`}
                {a.reports_to && ` · reports to ${a.reports_to}`}
              </p>
            </li>
          ))}
        </ul>
      </section>

      <PasswordCard />
    </div>
  );
}

function PasswordCard() {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: () => changePassword(current, next),
    onSuccess: () => {
      setCurrent("");
      setNext("");
      setAgain("");
      toast("Password changed. Your other devices are signed out.", "success");
    },
    onError: (e) =>
      setError(
        e instanceof ApiError ? e.message : "Could not change your password.",
      ),
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (next.length < 10) return setError("Use at least 10 characters.");
    if (next !== again) return setError("The two new passwords don't match.");
    setError(null);
    save.mutate();
  };
  return (
    <section className={card} aria-labelledby="rec-password">
      <h2
        id="rec-password"
        className="flex items-center gap-2 text-[18px] font-semibold"
      >
        <KeyRound className="size-5 text-primary" aria-hidden /> Change password
      </h2>
      <form onSubmit={submit} className="mt-3 flex flex-col gap-3" noValidate>
        <label className="flex flex-col gap-1.5 text-[13.5px] font-medium">
          Current password
          <input
            type="password"
            autoComplete="current-password"
            className={input}
            value={current}
            onChange={(e) => setCurrent(e.target.value)}
          />
        </label>
        <label className="flex flex-col gap-1.5 text-[13.5px] font-medium">
          New password (10+ characters)
          <input
            type="password"
            autoComplete="new-password"
            className={input}
            value={next}
            onChange={(e) => setNext(e.target.value)}
          />
        </label>
        <label className="flex flex-col gap-1.5 text-[13.5px] font-medium">
          New password again
          <input
            type="password"
            autoComplete="new-password"
            className={input}
            value={again}
            onChange={(e) => setAgain(e.target.value)}
          />
        </label>
        {error && (
          <p
            role="alert"
            className="rounded-xl bg-red-50 px-3.5 py-2.5 text-[14px] text-red-800 ring-1 ring-red-100"
          >
            {error}
          </p>
        )}
        <Button type="submit" disabled={save.isPending} className="self-start">
          {save.isPending && <Loader2 className="animate-spin" aria-hidden />}{" "}
          Change password
        </Button>
      </form>
    </section>
  );
}

function PersonRow({ x }: { x: Person }) {
  return (
    <li className="flex flex-col gap-1.5 py-3 sm:flex-row sm:items-center sm:gap-4">
      <span
        aria-hidden
        className="hidden size-10 shrink-0 place-items-center rounded-full bg-[oklch(0.93_0.03_150)] font-display text-[15px] text-primary sm:grid"
      >
        {initials(x.name)}
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[15px] font-semibold">
          {x.name}
          {x.is_me && (
            <span className="ml-2 text-[12.5px] font-medium text-foreground/50">
              (you)
            </span>
          )}
        </p>
        <p className="truncate text-[13.5px] text-foreground/70">
          {[x.designation_label, x.ward ?? x.department]
            .filter(Boolean)
            .join(", ")}
          {x.employee_id && (
            <span className="tabular-nums"> · {x.employee_id}</span>
          )}
        </p>
      </div>
      {!x.is_me && (
        <div className="flex shrink-0 flex-wrap gap-2">
          {x.phone && (
            <a
              href={`tel:${x.phone.replace(/\s/g, "")}`}
              className="inline-flex h-9 items-center gap-1.5 rounded-full bg-black/[0.05] px-3 text-[13px] font-semibold tabular-nums hover:bg-black/[0.08]"
            >
              <Phone className="size-3.5" aria-hidden /> {x.phone}
            </a>
          )}
          {x.email && (
            <a
              href={`mailto:${x.email}`}
              aria-label={`Email ${x.name}`}
              className="inline-flex h-9 items-center gap-1.5 rounded-full bg-black/[0.05] px-3 text-[13px] font-semibold hover:bg-black/[0.08]"
            >
              <Mail className="size-3.5" aria-hidden /> Email
            </a>
          )}
        </div>
      )}
    </li>
  );
}

function TeamCard({ t }: { t: Team }) {
  return (
    <section className={card}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[12px] font-semibold tracking-[0.12em] text-foreground/50 uppercase">
            {t.kind === "ward" ? "My ward" : "My department"}
          </p>
          <h2 className="mt-0.5 text-[20px] font-semibold">{t.name}</h2>
          <p className="text-[14px] text-foreground/70">
            {t.branch}
            {t.floor && ` · ${t.floor}`}
            {t.head &&
              ` · ${t.kind === "ward" ? "In-charge" : "Head"}: ${t.head}`}
          </p>
        </div>
        {t.phone && (
          <a
            href={`tel:${t.phone.replace(/\s/g, "")}`}
            className="inline-flex h-10 items-center gap-2 rounded-full bg-[oklch(0.24_0.04_168)] px-4 text-[14px] font-semibold text-white tabular-nums"
          >
            <Phone className="size-4" aria-hidden />{" "}
            {t.kind === "ward" ? "Nurse station" : "Department"} {t.phone}
          </a>
        )}
      </div>
      <ul className="mt-2 divide-y divide-black/5">
        {t.people.map((x) => (
          <PersonRow key={`${x.id}-${x.branch}`} x={x} />
        ))}
      </ul>
    </section>
  );
}

function MyTeam({ p }: { p: Profile }) {
  return (
    <div className="flex flex-col gap-6">
      {(p.reports_to.length > 0 || p.direct_reports.length > 0) && (
        <div className="grid gap-6 lg:grid-cols-2">
          {p.reports_to.length > 0 && (
            <section className={card}>
              <h2 className="text-[18px] font-semibold">I report to</h2>
              <ul className="mt-1 divide-y divide-black/5">
                {p.reports_to.map((x) => (
                  <PersonRow key={x.id} x={x} />
                ))}
              </ul>
            </section>
          )}
          {p.direct_reports.length > 0 && (
            <section className={card}>
              <h2 className="text-[18px] font-semibold">Reports to me</h2>
              <ul className="mt-1 divide-y divide-black/5">
                {p.direct_reports.map((x) => (
                  <PersonRow key={x.id} x={x} />
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
      {p.teams.length === 0 && (
        <p className={cn(card, "text-[15px] text-foreground/70")}>
          You are not in a department or ward. Your whole branch is in the
          Directory.
        </p>
      )}
      {p.teams.map((t) => (
        <TeamCard key={`${t.kind}-${t.name}-${t.branch}`} t={t} />
      ))}
    </div>
  );
}

function Fact({
  icon,
  label,
  children,
}: {
  icon: ReactNode;
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="flex gap-3 rounded-2xl bg-black/[0.03] px-4 py-3">
      <span className="mt-0.5 text-primary">{icon}</span>
      <div className="min-w-0">
        <p className="text-[13px] text-foreground/60">{label}</p>
        <p className="text-[15px] font-medium break-words">{children}</p>
      </div>
    </div>
  );
}

function BranchCard({ b }: { b: Branch }) {
  return (
    <section className={card}>
      <h2 className="text-[20px] font-semibold">{b.name}</h2>
      <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <Fact icon={<MapPin className="size-4" />} label="Address">
          {b.address}
          {b.pin_code && ` ${b.pin_code}`}
        </Fact>
        <Fact icon={<Phone className="size-4" />} label="Reception">
          <a
            href={`tel:${b.phone.replace(/\s/g, "")}`}
            className="tabular-nums underline-offset-4 hover:underline"
          >
            {b.phone}
          </a>
        </Fact>
        <Fact icon={<Siren className="size-4" />} label="Emergency">
          <a
            href={`tel:${b.emergency_phone.replace(/\s/g, "")}`}
            className="font-semibold text-red-700 tabular-nums underline-offset-4 hover:underline"
          >
            {b.emergency_phone}
          </a>
        </Fact>
        <Fact icon={<Building2 className="size-4" />} label="Beds">
          {b.beds ?? "—"}
        </Fact>
        <Fact
          icon={<ShieldCheck className="size-4" />}
          label="NABH accreditation"
        >
          {b.nabh_cert_no
            ? `${b.nabh_level ?? "Accredited"} · ${b.nabh_cert_no}${b.nabh_valid_until ? `, valid to ${date.format(new Date(b.nabh_valid_until))}` : ""}`
            : "Not accredited"}
        </Fact>
        <Fact
          icon={<IdCard className="size-4" />}
          label="KPME registration / HFR ID"
        >
          {[b.kpme_reg_no, b.hfr_id].filter(Boolean).join(" · ") || "—"}
        </Fact>
      </div>
      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <div>
          <h3 className="text-[15px] font-semibold">Departments</h3>
          <ul className="mt-1 divide-y divide-black/5">
            {b.departments.map((d) => (
              <li
                key={d.id}
                className="flex items-center justify-between gap-3 py-2.5 text-[15px]"
              >
                <span>{d.name}</span>
                {d.phone && (
                  <a
                    href={`tel:${d.phone.replace(/\s/g, "")}`}
                    className="text-[14px] text-foreground/70 tabular-nums hover:text-foreground"
                  >
                    {d.phone}
                  </a>
                )}
              </li>
            ))}
          </ul>
        </div>
        <div>
          <h3 className="text-[15px] font-semibold">
            Wards and nurse stations
          </h3>
          <ul className="mt-1 divide-y divide-black/5">
            {b.wards.map((w) => (
              <li
                key={w.id}
                className="flex items-center justify-between gap-3 py-2.5 text-[15px]"
              >
                <span>
                  {w.name}
                  {w.floor && (
                    <span className="text-foreground/55"> · {w.floor}</span>
                  )}
                </span>
                <a
                  href={`tel:${w.phone.replace(/\s/g, "")}`}
                  className="text-[14px] text-foreground/70 tabular-nums hover:text-foreground"
                >
                  {w.phone}
                </a>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}

function Hospital({ p }: { p: Profile }) {
  return (
    <div className="flex flex-col gap-6">
      <section
        className={cn(card, "flex flex-wrap items-center gap-x-6 gap-y-1")}
      >
        <h2 className="font-display text-[26px] font-medium">{p.hospital}</h2>
        {p.legal_name && (
          <p className="text-[14px] text-foreground/65">
            Run by {p.legal_name}
          </p>
        )}
      </section>
      {p.branches.map((b) => (
        <BranchCard key={b.id} b={b} />
      ))}
      {p.other_branches.length > 0 && (
        <section className={card}>
          <h2 className="text-[18px] font-semibold">
            Other branches in the group
          </h2>
          <p className="text-[14px] text-foreground/65">
            For referrals and transfers.
          </p>
          <ul className="mt-2 divide-y divide-black/5">
            {p.other_branches.map((b) => (
              <li
                key={b.id}
                className="flex flex-col gap-1 py-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <span>
                  <span className="block text-[15px] font-semibold">
                    {b.name}
                  </span>
                  <span className="block text-[13.5px] text-foreground/65">
                    {b.address}
                  </span>
                </span>
                <span className="flex gap-3 text-[14px] tabular-nums">
                  <a
                    href={`tel:${b.phone.replace(/\s/g, "")}`}
                    className="hover:underline"
                  >
                    {b.phone}
                  </a>
                  <a
                    href={`tel:${b.emergency_phone.replace(/\s/g, "")}`}
                    className="font-semibold text-red-700 hover:underline"
                  >
                    Emergency {b.emergency_phone}
                  </a>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function Directory({ p }: { p: Profile }) {
  const branches = p.branches;
  const [branchId, setBranchId] = useState<string>("");
  const [q, setQ] = useState("");
  const people = useQuery({
    queryKey: ["org", "directory", branchId],
    queryFn: () => getDirectory(branchId || undefined),
  });
  const shown = useMemo(() => {
    const term = q.trim().toLowerCase();
    const list = people.data ?? [];
    if (!term) return list;
    return list.filter((x) =>
      [x.name, x.designation_label, x.department, x.ward, x.employee_id].some(
        (v) => v?.toLowerCase().includes(term),
      ),
    );
  }, [people.data, q]);
  const groups = useMemo(() => {
    const out = new Map<string, Person[]>();
    for (const x of shown) {
      const key =
        branches.length > 1 && !branchId
          ? `${x.branch} · ${x.department ?? x.ward ?? "Administration"}`
          : (x.department ?? x.ward ?? "Administration");
      out.set(key, [...(out.get(key) ?? []), x]);
    }
    return [...out.entries()];
  }, [shown, branches.length, branchId]);
  return (
    <section className={card} aria-labelledby="dir-title">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <h2
          id="dir-title"
          className="flex items-center gap-2 text-[18px] font-semibold"
        >
          <Users className="size-5 text-primary" aria-hidden /> Staff directory
          {people.data && (
            <span className="text-[14px] font-normal text-foreground/55">
              · {shown.length}
            </span>
          )}
        </h2>
        <div className="flex gap-2 sm:ml-auto">
          {branches.length > 1 && (
            <select
              aria-label="Branch"
              className={cn(input, "w-auto")}
              value={branchId}
              onChange={(e) => setBranchId(e.target.value)}
            >
              <option value="">All branches</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name.split(", ").at(-1)}
                </option>
              ))}
            </select>
          )}
          <div className="relative min-w-0 flex-1 sm:w-64 sm:flex-none">
            <Search
              className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden
            />
            <input
              type="search"
              aria-label="Search staff"
              placeholder="Name, role, ward or ID"
              className={cn(input, "pl-9")}
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </div>
        </div>
      </div>
      {people.isPending && (
        <PageSkeleton label="Loading the directory" blocks={2} />
      )}
      {people.isError && (
        <p className="mt-3 text-destructive">Could not load the directory.</p>
      )}
      {people.data && shown.length === 0 && (
        <p className="mt-4 text-[15px] text-foreground/65">
          Nobody matches “{q}”.
        </p>
      )}
      <div className="mt-2 flex flex-col gap-4">
        {groups.map(([group, list]) => (
          <div key={group}>
            <p className="pt-2 text-[12px] font-semibold tracking-[0.12em] text-foreground/50 uppercase">
              {group}
            </p>
            <ul className="divide-y divide-black/5">
              {list.map((x) => (
                <PersonRow
                  key={`${x.id}-${x.branch}-${x.ward ?? x.department ?? ""}`}
                  x={x}
                />
              ))}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}
