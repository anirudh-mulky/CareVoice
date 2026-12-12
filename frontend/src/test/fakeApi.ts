/** Route fetch() calls to handlers by "METHOD /path" for component tests. */
import { vi } from "vitest";

type Handler = (body: unknown, url: URL) => { status?: number; body: unknown };

/** Signed in as the demo doctor unless a test overrides these. */
const DEFAULT_ROUTES: Record<string, Handler> = {
  "GET /api/v1/auth/me": () => ({
    body: { id: "dr-priya", name: "Dr. Priya", role: "doctor", hospital: "CareVoice Demo Hospital", demo: true },
  }),
  "GET /api/v1/auth/options": () => ({ body: { demo_login: true, signup: true } }),
};

export function fakeApi(given: Record<string, Handler>) {
  const routes = { ...DEFAULT_ROUTES, ...given };
  const calls: { method: string; path: string; body: unknown; headers: Headers }[] = [];
  const fetchMock = vi.fn(async (input: Request | string, init?: RequestInit) => {
    const request = typeof input === "string" ? new Request(input, init) : input;
    const url = new URL(request.url);
    const text = request.method === "GET" ? "" : await request.text();
    const body = text ? JSON.parse(text) : undefined;
    calls.push({ method: request.method, path: url.pathname, body, headers: request.headers });
    const key = Object.keys(routes).find((k) => {
      const [method, pattern] = k.split(" ");
      const re = new RegExp(`^${(pattern ?? "").replace(/:\w+/g, "[^/]+")}$`);
      return method === request.method && re.test(url.pathname);
    });
    if (!key) return Response.json({ error: { code: "not_found", message: "no route" } }, { status: 404 });
    const res = routes[key]!(body, url);
    if (res.status === 204) return new Response(null, { status: 204 });
    return Response.json(res.body, { status: res.status ?? 200 });
  });
  vi.stubGlobal("fetch", fetchMock);
  return calls;
}
