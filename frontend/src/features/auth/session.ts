/**
 * Mock sign-in for the Round 2 demo. Only the person's name and role are kept, in this
 * browser; passwords and codes are never stored or sent anywhere. No screen is locked behind
 * it: the demo flow works without signing in.
 */
export type Role = "doctor" | "patient";
export type MockSession = {
  role: Role;
  name: string;
  detail?: string;
  signedInAt: string;
};

const KEY = "carevoice.mock-session";

export function getSession(): MockSession | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<MockSession>;
    return value.role === "doctor" || value.role === "patient"
      ? {
          role: value.role,
          name: String(value.name ?? ""),
          detail: value.detail,
          signedInAt: String(value.signedInAt ?? ""),
        }
      : null;
  } catch {
    return null;
  }
}

export function signIn(role: Role, name: string, detail?: string): MockSession {
  const session = {
    role,
    name: name.trim(),
    detail,
    signedInAt: new Date().toISOString(),
  };
  try {
    localStorage.setItem(KEY, JSON.stringify(session));
  } catch {
    // storage blocked (private mode): the session lasts for this page only
  }
  return session;
}

export function signOut(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // nothing stored
  }
}

/** "priya@hospital.in" -> "Priya" (for a friendly greeting from an email-only sign-in). */
export function nameFromEmail(email: string): string {
  const local = email.split("@")[0] ?? "";
  const first = local.split(/[._-]/)[0] ?? "";
  return first ? first[0]!.toUpperCase() + first.slice(1) : "";
}
