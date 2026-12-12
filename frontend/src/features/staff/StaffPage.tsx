import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BadgeCheck,
  Check,
  Copy,
  Link2,
  Loader2,
  Power,
  ShieldAlert,
  UserPlus,
  X,
} from "lucide-react";
import { type FormEvent, useMemo, useState } from "react";
import { ApiError } from "@/shared/api/client";
import { can, useMe } from "@/shared/auth";
import { cn } from "@/shared/lib/utils";
import { toast } from "@/shared/toast";
import { Button } from "@/shared/ui/button";
import { PageSkeleton } from "@/shared/ui/skeleton";
import {
  getOrg,
  type Invite,
  type InviteIn,
  listInvites,
  listStaff,
  type Org,
  revokeInvite,
  sendInvite,
  setActive,
  type StaffMember,
  verifyRegistration,
} from "./api";

const ROLES: {
  value: InviteIn["designation"];
  label: string;
  needs: "department" | "ward" | null;
  title: string;
}[] = [
  {
    value: "consultant",
    label: "Consultant",
    needs: "department",
    title: "Dr.",
  },
  { value: "resident", label: "Resident", needs: "department", title: "Dr." },
  {
    value: "hod",
    label: "Head of department",
    needs: "department",
    title: "Dr.",
  },
  { value: "staff_nurse", label: "Staff nurse", needs: "ward", title: "Ms." },
  {
    value: "nurse_in_charge",
    label: "Nurse in-charge",
    needs: "ward",
    title: "Sr.",
  },
  {
    value: "care_coordinator",
    label: "Care coordinator",
    needs: null,
    title: "Ms.",
  },
];
const COUNCILS = [
  "Karnataka Medical Council",
  "Karnataka State Nursing Council",
  "National Medical Commission",
  "Other state council",
];
const card =
  "rounded-3xl bg-white/90 p-5 shadow-[0_1px_2px_rgb(0_0_0/0.04),0_12px_32px_-20px_rgb(0_0_0/0.18)] ring-1 ring-black/5 sm:p-6";
const input =
  "h-11 w-full rounded-xl border border-black/10 bg-white px-3 text-[15px] outline-none focus-visible:border-primary/60 focus-visible:ring-4 focus-visible:ring-primary/12";

/** Staff administration, as a hospital does it: the group admin (every branch) or a medical
 *  superintendent (their branch) invites doctors and nurses, checks their council registration
 *  and switches accounts off. Nobody signs themselves up. */
export function StaffPage() {
  const me = useMe().data;
  const staff = useQuery({ queryKey: ["org", "staff"], queryFn: listStaff });
  const invites = useQuery({
    queryKey: ["org", "invites"],
    queryFn: listInvites,
  });
  const org = useQuery({ queryKey: ["org"], queryFn: getOrg });
  const [inviting, setInviting] = useState(false);

  if (!can(me, "invite_staff")) {
    return (
      <p className="text-[16px] text-foreground/75">
        Only your hospital admin or medical superintendent manages staff.
      </p>
    );
  }
  const waiting =
    staff.data?.filter(
      (s) => s.registration_no && !s.registration_verified_at,
    ) ?? [];
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-[34px] leading-[1.08] font-medium tracking-[-0.02em] sm:text-[46px]">
            Staff
          </h1>
          <p className="mt-1 max-w-2xl text-[16px] text-foreground/75">
            {me?.branch && me.designation !== "org_admin"
              ? me.branch.name
              : "Every branch"}
            . Invite people, check their registration on the council&apos;s
            register, and switch off accounts of people who leave.
          </p>
        </div>
        <Button
          size="lg"
          className="min-h-12 px-6"
          onClick={() => setInviting((v) => !v)}
        >
          {inviting ? <X aria-hidden /> : <UserPlus aria-hidden />}{" "}
          {inviting ? "Close" : "Invite staff"}
        </Button>
      </div>

      {inviting && org.data && (
        <InviteForm org={org.data} me={me} onDone={() => setInviting(false)} />
      )}

      {waiting.length > 0 && (
        <section className="flex items-start gap-3 rounded-2xl bg-amber-50 px-4 py-3.5 text-[15px] text-amber-950 ring-1 ring-amber-200">
          <ShieldAlert
            className="mt-0.5 size-5 shrink-0 text-amber-600"
            aria-hidden
          />
          <p>
            <strong>
              {waiting.length} registration{waiting.length === 1 ? "" : "s"} to
              check.
            </strong>{" "}
            Until you check them, they can read their patients but not send a
            discharge.
          </p>
        </section>
      )}

      {(invites.data?.length ?? 0) > 0 && (
        <section className={card} aria-labelledby="invites">
          <h2 id="invites" className="text-[18px] font-semibold">
            Waiting to join
          </h2>
          <ul className="mt-3 divide-y divide-black/5">
            {invites.data?.map((i) => (
              <InviteRow key={i.id} invite={i} />
            ))}
          </ul>
        </section>
      )}

      <section className={card} aria-labelledby="people">
        <h2 id="people" className="text-[18px] font-semibold">
          People{" "}
          {staff.data ? (
            <span className="font-normal text-foreground/50">
              · {staff.data.length}
            </span>
          ) : null}
        </h2>
        {staff.isPending && <PageSkeleton label="Loading staff" blocks={2} />}
        {staff.isError && (
          <p className="mt-3 text-destructive">Could not load staff.</p>
        )}
        <ul className="mt-3 divide-y divide-black/5">
          {staff.data?.map((s) => (
            <StaffRow key={s.id} person={s} self={s.id === me?.id} />
          ))}
        </ul>
      </section>
    </div>
  );
}

function StaffRow({ person: s, self }: { person: StaffMember; self: boolean }) {
  const queryClient = useQueryClient();
  const refresh = () =>
    void queryClient.invalidateQueries({ queryKey: ["org"] });
  const verify = useMutation({
    mutationFn: () => verifyRegistration(s.id),
    onSuccess: () => {
      toast(`Registration checked for ${s.name}.`, "success");
      refresh();
    },
    onError: (e) =>
      toast(e instanceof ApiError ? e.message : "Could not save.", "error"),
  });
  const toggle = useMutation({
    mutationFn: () => setActive(s.id, !s.active),
    onSuccess: () => {
      toast(
        s.active
          ? `${s.name} can no longer sign in.`
          : `${s.name} can sign in again.`,
        "success",
      );
      refresh();
    },
    onError: (e) =>
      toast(e instanceof ApiError ? e.message : "Could not save.", "error"),
  });
  const primary = s.assignments[0];
  const where = primary
    ? [primary.ward ?? primary.department, primary.branch.split(", ").at(-1)]
        .filter(Boolean)
        .join(" · ")
    : "";
  return (
    <li
      className={cn(
        "flex flex-col gap-3 py-3.5 sm:flex-row sm:items-center",
        !s.active && "opacity-55",
      )}
    >
      <div className="min-w-0 flex-1">
        <p className="truncate text-[15.5px] font-semibold">
          {s.name}{" "}
          {s.employee_id && (
            <span className="ml-1 text-[13px] font-normal text-foreground/50">
              {s.employee_id}
            </span>
          )}
        </p>
        <p className="truncate text-[14px] text-foreground/70">
          {s.designation_label}
          {where && ` · ${where}`}
          {s.assignments.length > 1 &&
            ` · also ${s.assignments.length - 1} more`}
        </p>
        {s.registration_no && (
          <p className="mt-0.5 text-[13px] text-foreground/60">
            {s.council} {s.registration_no}
            {s.registration_verified_at ? (
              <span className="ml-2 inline-flex items-center gap-1 text-emerald-700">
                <BadgeCheck className="size-3.5" aria-hidden /> checked by{" "}
                {s.registration_verified_by}
              </span>
            ) : (
              <span className="ml-2 font-medium text-amber-700">
                not checked yet
              </span>
            )}
          </p>
        )}
      </div>
      {!self && (
        <div className="flex shrink-0 gap-2">
          {s.registration_no && !s.registration_verified_at && s.active && (
            <Button
              size="sm"
              onClick={() => verify.mutate()}
              disabled={verify.isPending}
            >
              {verify.isPending ? (
                <Loader2 className="animate-spin" aria-hidden />
              ) : (
                <Check aria-hidden />
              )}{" "}
              Registration checked
            </Button>
          )}
          <Button
            size="sm"
            variant="outline"
            onClick={() => toggle.mutate()}
            disabled={toggle.isPending}
          >
            <Power aria-hidden /> {s.active ? "Switch off" : "Switch on"}
          </Button>
        </div>
      )}
    </li>
  );
}

function InviteRow({ invite: i }: { invite: Invite }) {
  const queryClient = useQueryClient();
  const revoke = useMutation({
    mutationFn: () => revokeInvite(i.id),
    onSuccess: () =>
      void queryClient.invalidateQueries({ queryKey: ["org", "invites"] }),
  });
  const url = i.link
    ? new URL(i.link, window.location.origin).toString()
    : null;
  return (
    <li className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center">
      <div className="min-w-0 flex-1">
        <p className="truncate text-[15px] font-semibold">{i.name}</p>
        <p className="truncate text-[14px] text-foreground/70">
          {i.designation_label} ·{" "}
          {[i.ward ?? i.department, i.branch.split(", ").at(-1)]
            .filter(Boolean)
            .join(" · ")}{" "}
          · invited by {i.invited_by}
        </p>
      </div>
      <div className="flex gap-2">
        {url && <CopyLink url={url} />}
        <Button
          size="sm"
          variant="ghost"
          onClick={() => revoke.mutate()}
          disabled={revoke.isPending}
        >
          Cancel invite
        </Button>
      </div>
    </li>
  );
}

function CopyLink({ url }: { url: string }) {
  return (
    <Button
      size="sm"
      variant="outline"
      onClick={() => {
        void navigator.clipboard?.writeText(url).then(
          () =>
            toast(
              "Invite link copied. Send it to them on WhatsApp or email.",
              "success",
            ),
          () => toast(url, "info"),
        );
      }}
    >
      <Copy aria-hidden /> Copy link
    </Button>
  );
}

function InviteForm({
  org,
  me,
  onDone,
}: {
  org: Org;
  me: ReturnType<typeof useMe>["data"];
  onDone: () => void;
}) {
  const queryClient = useQueryClient();
  const isGroupAdmin = me?.designation === "org_admin" || !me?.designation;
  const branches = isGroupAdmin
    ? org.branches
    : org.branches.filter((b) => me?.branches?.some((m) => m.id === b.id));
  const [form, setForm] = useState({
    designation: "consultant" as InviteIn["designation"],
    title: "Dr.",
    name: "",
    email: "",
    phone: "",
    employee_id: "",
    branch_id: branches[0]?.id ?? "",
    department_id: "",
    ward_id: "",
    council: COUNCILS[0]!,
    registration_no: "",
    registration_year: "",
    qualifications: "",
  });
  const [error, setError] = useState<string | null>(null);
  const [made, setMade] = useState<Invite | null>(null);
  const set = (k: keyof typeof form, v: string) =>
    setForm((f) => ({ ...f, [k]: v }));
  const role = ROLES.find((r) => r.value === form.designation)!;
  const branch = branches.find((b) => b.id === form.branch_id);
  const clinical = role.needs !== null;
  const wards = useMemo(() => branch?.wards ?? [], [branch]);

  const send = useMutation({
    mutationFn: sendInvite,
    onSuccess: (invite) => {
      setMade(invite);
      void queryClient.invalidateQueries({ queryKey: ["org", "invites"] });
    },
    onError: (e) =>
      setError(
        e instanceof ApiError ? e.message : "Could not send the invite.",
      ),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (form.name.trim().length < 2) return setError("Enter their full name.");
    setError(null);
    const ward = wards.find((w) => w.id === form.ward_id);
    send.mutate({
      title: form.title,
      name: form.name.trim(),
      email: form.email.trim(),
      phone: form.phone.trim(),
      employee_id: form.employee_id.trim() || null,
      designation: form.designation,
      branch_id: form.branch_id,
      department_id:
        role.needs === "ward"
          ? (ward?.department_id ?? null)
          : form.department_id || null,
      ward_id: role.needs === "ward" ? form.ward_id || null : null,
      council: clinical ? form.council : null,
      registration_no: clinical ? form.registration_no.trim() || null : null,
      registration_year:
        clinical && form.registration_year
          ? Number(form.registration_year)
          : null,
      qualifications: form.qualifications.trim() || null,
    } as InviteIn);
  };

  if (made) {
    const url = made.link
      ? new URL(made.link, window.location.origin).toString()
      : "";
    return (
      <section className={cn(card, "flex flex-col gap-3")}>
        <p className="flex items-center gap-2 text-[17px] font-semibold">
          <Link2 className="size-5 text-primary" aria-hidden /> Invite ready for{" "}
          {made.name}
        </p>
        <p className="text-[15px] text-foreground/75">
          Send this link to them. It works once, for 72 hours. They set their
          own password; you never see it.
        </p>
        <code className="rounded-xl bg-black/[0.04] px-3 py-2.5 text-[13.5px] break-all">
          {url}
        </code>
        <div className="flex gap-2">
          <CopyLink url={url} />
          <Button size="sm" variant="ghost" onClick={onDone}>
            Done
          </Button>
        </div>
      </section>
    );
  }

  return (
    <form
      onSubmit={submit}
      className={cn(card, "grid gap-4 sm:grid-cols-2")}
      noValidate
    >
      <Field label="Role">
        <select
          className={input}
          value={form.designation}
          onChange={(e) => {
            const next = ROLES.find((r) => r.value === e.target.value)!;
            setForm((f) => ({
              ...f,
              designation: next.value,
              title: next.title,
              council: next.needs === "ward" ? COUNCILS[1]! : COUNCILS[0]!,
            }));
          }}
        >
          {ROLES.map((r) => (
            <option key={r.value} value={r.value}>
              {r.label}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Branch">
        <select
          className={input}
          value={form.branch_id}
          onChange={(e) => set("branch_id", e.target.value)}
        >
          {branches.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </select>
      </Field>
      {role.needs === "department" && (
        <Field label="Department">
          <select
            className={input}
            value={form.department_id}
            onChange={(e) => set("department_id", e.target.value)}
          >
            <option value="">Pick a department</option>
            {branch?.departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </Field>
      )}
      {role.needs === "ward" && (
        <Field label="Ward">
          <select
            className={input}
            value={form.ward_id}
            onChange={(e) => set("ward_id", e.target.value)}
          >
            <option value="">Pick a ward</option>
            {wards.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </select>
        </Field>
      )}
      <Field label="Full name">
        <div className="flex gap-2">
          <select
            className={cn(input, "w-24")}
            value={form.title}
            onChange={(e) => set("title", e.target.value)}
          >
            {["Dr.", "Sr.", "Mr.", "Ms.", "Mrs."].map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
          <input
            className={input}
            value={form.name}
            onChange={(e) => set("name", e.target.value)}
            placeholder="Nikhil Joshi"
          />
        </div>
      </Field>
      <Field label="Work email">
        <input
          className={input}
          type="email"
          value={form.email}
          onChange={(e) => set("email", e.target.value)}
        />
      </Field>
      <Field label="Mobile">
        <input
          className={input}
          inputMode="tel"
          value={form.phone}
          onChange={(e) => set("phone", e.target.value)}
          placeholder="+91 98765 43210"
        />
      </Field>
      <Field label="Employee ID (optional)">
        <input
          className={input}
          value={form.employee_id}
          onChange={(e) => set("employee_id", e.target.value)}
          placeholder="VH-JYN-1192"
        />
      </Field>
      {clinical && (
        <>
          <Field label="Council">
            <select
              className={input}
              value={form.council}
              onChange={(e) => set("council", e.target.value)}
            >
              {COUNCILS.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </Field>
          <Field label="Registration number">
            <div className="flex gap-2">
              <input
                className={input}
                value={form.registration_no}
                onChange={(e) => set("registration_no", e.target.value)}
              />
              <input
                className={cn(input, "w-28")}
                inputMode="numeric"
                placeholder="Year"
                value={form.registration_year}
                onChange={(e) => set("registration_year", e.target.value)}
              />
            </div>
          </Field>
        </>
      )}
      <Field label="Qualifications (optional)">
        <input
          className={input}
          value={form.qualifications}
          onChange={(e) => set("qualifications", e.target.value)}
          placeholder="MBBS, MS (Ophthalmology)"
        />
      </Field>
      {error && (
        <p
          role="alert"
          className="rounded-xl bg-red-50 px-3.5 py-2.5 text-[14px] text-red-800 ring-1 ring-red-100 sm:col-span-2"
        >
          {error}
        </p>
      )}
      <div className="flex items-center gap-3 sm:col-span-2">
        <Button type="submit" size="lg" disabled={send.isPending}>
          {send.isPending ? (
            <Loader2 className="animate-spin" aria-hidden />
          ) : (
            <UserPlus aria-hidden />
          )}{" "}
          Create invite link
        </Button>
        <p className="text-[13px] text-foreground/60">
          Check their registration on the council&apos;s register after they
          join.
        </p>
      </div>
    </form>
  );
}

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <label className="flex flex-col gap-1.5 text-[13.5px] font-medium">
      {label}
      {children}
    </label>
  );
}
