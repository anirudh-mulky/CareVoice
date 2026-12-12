/**
 * Staff sign-in against the backend (HTTP-only session cookie; nothing secret is kept in
 * the browser's storage). Patients don't sign in: their link is their key.
 */
import { useQuery } from "@tanstack/react-query";
import { ApiError } from "./api/client";

export type BranchRef = { id: string; name: string; short_code: string };
export type StaffView = "mine" | "department" | "ward" | "branch" | "org";
export type Me = {
  id: string;
  name: string;
  role: string;
  hospital: string;
  demo?: boolean;
  title?: string | null;
  designation?: string | null;
  designation_label?: string;
  employee_id?: string | null;
  branch?: BranchRef | null;
  department?: string | null;
  ward?: string | null;
  branches?: BranchRef[];
  /** Dashboard views this person may pick; the first is their default. */
  views?: StaffView[];
  /** What their designation allows (backend core/permissions.py). */
  can?: string[];
};
export type AuthOptions = { demo_login: boolean; signup: boolean };
export type DemoPerson = { key: string; name: string; designation_label: string; where: string; branch: string };
export type InviteView = {
  name: string;
  email: string;
  employee_id: string | null;
  designation_label: string;
  hospital: string;
  branch: string;
  department: string | null;
  ward: string | null;
  invited_by: string;
  expires_at: string;
};

async function call<T>(method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
  const url = typeof window === "undefined" ? path : new URL(path, window.location.origin).toString();
  const res = await globalThis.fetch(url, {
    method,
    credentials: "same-origin",
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (res.status === 204) return undefined as T;
  const data = (await res.json().catch(() => ({}))) as { error?: { code?: string; message?: string } };
  if (!res.ok) {
    throw new ApiError(res.status, data.error?.message ?? `Request failed (${res.status})`, data.error?.code);
  }
  return data as T;
}

/** Work email or employee ID ("VH-JYN-1042"), and password. */
export const staffLogin = (login: string, password: string) =>
  call<Me>("POST", "/api/v1/auth/login", { login, password });
export const staffSignup = (name: string, email: string, password: string) =>
  call<Me>("POST", "/api/v1/auth/signup", { name, email, password });
/** Demo deploy only: sign in as a seeded person ("dr-priya"), or the demo doctor or nurse. */
export const demoLogin = (role: "doctor" | "nurse" = "doctor", person?: string) =>
  call<Me>(
    "POST",
    `/api/v1/auth/demo${person ? `?person=${encodeURIComponent(person)}` : role === "nurse" ? "?role=nurse" : ""}`,
  );
export const demoPeople = () => call<DemoPerson[]>("GET", "/api/v1/auth/demo-people");
export const getInvite = (token: string) => call<InviteView>("GET", `/api/v1/auth/invite/${encodeURIComponent(token)}`);
export const acceptInvite = (token: string, password: string) =>
  call<Me>("POST", `/api/v1/auth/invite/${encodeURIComponent(token)}/accept`, { password });

/** Whether the signed-in person's designation allows an action. Older servers send no list:
 *  everything is allowed and the server still checks. */
export const can = (me: Me | null | undefined, action: string) => !me?.can || me.can.includes(action);

/** Remedies, replies to patients and closing care are treating doctors' decisions. */
export const isDoctor = (me: Me | null | undefined) =>
  !me || (me.can ? me.can.includes("reply_remedy_close") : me.role === "doctor");

/** "Consultant, Ophthalmology · Vriksha Hospitals, Jayanagar" */
export function roleLine(me: Me): string {
  const role = [me.designation_label, me.ward ?? me.department].filter(Boolean).join(", ");
  const place = me.branch?.name ?? me.hospital;
  return [role, place].filter(Boolean).join(" · ") || "CareVoice";
}
export const staffLogout = () => call<void>("POST", "/api/v1/auth/logout");

/** The signed-in staff member, or null when nobody is signed in. */
export async function getMe(): Promise<Me | null> {
  try {
    return await call<Me>("GET", "/api/v1/auth/me");
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) return null;
    throw e;
  }
}

export const ME_KEY = ["me"] as const;

export function useMe() {
  return useQuery({ queryKey: ME_KEY, queryFn: getMe, staleTime: 60_000, retry: false });
}

export function useAuthOptions() {
  return useQuery({
    queryKey: ["auth-options"],
    queryFn: () => call<AuthOptions>("GET", "/api/v1/auth/options"),
    staleTime: 300_000,
    retry: false,
  });
}
