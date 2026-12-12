/**
 * Staff sign-in against the backend (HTTP-only session cookie; nothing secret is kept in
 * the browser's storage). Patients don't sign in: their link is their key.
 */
import { useQuery } from "@tanstack/react-query";
import { ApiError } from "./api/client";

export type Me = { id: string; name: string; role: string; hospital: string; demo?: boolean };
export type AuthOptions = { demo_login: boolean; signup: boolean };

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

export const staffLogin = (email: string, password: string) =>
  call<Me>("POST", "/api/v1/auth/login", { email, password });
export const staffSignup = (name: string, email: string, password: string) =>
  call<Me>("POST", "/api/v1/auth/signup", { name, email, password });
/** The demo doctor, or the demo nurse (who discharges and runs teach-back; remedies stay with doctors). */
export const demoLogin = (role: "doctor" | "nurse" = "doctor") =>
  call<Me>("POST", `/api/v1/auth/demo${role === "nurse" ? "?role=nurse" : ""}`);

/** Remedies, replies to patients and closing care are doctors' decisions. */
export const isDoctor = (me: Me | null | undefined) => !me || me.role === "doctor";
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
