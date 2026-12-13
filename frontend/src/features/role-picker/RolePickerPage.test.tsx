import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { afterEach, vi } from "vitest";
import { routes } from "@/app/routes";

function renderAt(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  return render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

afterEach(() => vi.unstubAllGlobals());

test("main screen offers the doctor and patient roles", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json({ status: "ok", mode: "demo", version: "0.1.0" })),
  );
  renderAt("/");
  expect(screen.getByRole("link", { name: /I'm a doctor/ })).toHaveAttribute("href", "/login?role=doctor");
  expect(screen.getByRole("link", { name: /I'm a patient/ })).toHaveAttribute("href", "/login?role=patient");
  // Until the server says the demo is open, the page never promises "no account".
  expect(screen.getByText(/Staff sign in with their hospital account/)).toBeInTheDocument();
  expect(screen.queryByText(/The demo ward is open/)).not.toBeInTheDocument();
});

test("the open demo is announced only when the server runs it", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input instanceof Request ? input.url : input);
      return url.includes("/auth/options")
        ? Response.json({ demo_login: true, signup: false })
        : Response.json({ status: "ok", mode: "demo", version: "0.1.0" });
    }),
  );
  renderAt("/");
  expect(await screen.findByText(/The demo ward is open\. No account, no keys/)).toBeInTheDocument();
  expect(screen.getAllByRole("link", { name: /Open the demo ward/ }).length).toBeGreaterThan(0);
});

test("unknown screens show a placeholder, not a blank page", () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json({})),
  );
  renderAt("/somewhere-not-built");
  expect(screen.getByText(/on its way/)).toBeInTheDocument();
});
