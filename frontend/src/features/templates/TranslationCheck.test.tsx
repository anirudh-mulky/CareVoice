import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { afterEach, vi } from "vitest";
import { routes } from "@/app/routes";
import { fakeApi } from "@/test/fakeApi";

const BASE = {
  "GET /api/v1/health": () => ({ body: { status: "ok", mode: "demo", version: "0.1.0" } }),
  "GET /api/v1/system/status": () => ({ body: { mode: "demo", key_not_set: false, providers: [] } }),
  "GET /api/v1/discharges": () => ({ body: [] }),
};

const SUMMARY = {
  id: "t-cat",
  version: 1,
  name: "Cataract surgery",
  condition: "Cataract",
  medicines: 1,
  red_flags: 2,
  minor_symptoms: 0,
  languages: ["en", "kn", "ta"],
  created_at: "2026-11-26T10:00:00Z",
};

function template(checkedBy: string | null) {
  return {
    ...SUMMARY,
    versions: [1],
    medicines: [],
    dos: [],
    donts: [],
    red_flags: [{ id: "rf_vision", label_en: "Sudden loss of vision", keywords: {}, concepts: [] }],
    minor_symptoms: [],
    reminders: [],
    follow_up_day: 7,
    translations: {},
    checks: [
      { language: "kn", verified_by: checkedBy, verified_at: checkedBy ? "2026-12-11T10:00:00Z" : null },
      { language: "ta", verified_by: null, verified_at: null },
    ],
  };
}

function open(path: string) {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <RouterProvider router={createMemoryRouter(routes, { initialEntries: [path] })} />
    </QueryClientProvider>,
  );
}

afterEach(() => vi.unstubAllGlobals());

test("the templates page says which languages no native speaker has checked", async () => {
  fakeApi({ ...BASE, "GET /api/v1/templates": () => ({ body: [{ ...SUMMARY, unchecked_languages: ["kn", "ta"] }] }) });
  open("/doctor/templates");
  expect(await screen.findByText(/Not yet checked by a native speaker: ಕನ್ನಡ, தமிழ்/)).toBeInTheDocument();
});

test("the note is gone when every language is checked", async () => {
  fakeApi({ ...BASE, "GET /api/v1/templates": () => ({ body: [{ ...SUMMARY, unchecked_languages: [] }] }) });
  open("/doctor/templates");
  expect(await screen.findByText("Cataract surgery")).toBeInTheDocument();
  expect(screen.queryByText(/Not yet checked by a native speaker/)).not.toBeInTheDocument();
});

test("a doctor marks a translation checked and the badge goes away", async () => {
  let checkedBy: string | null = null;
  const calls = fakeApi({
    ...BASE,
    "GET /api/v1/templates/t-cat": () => ({ body: template(checkedBy) }),
    "POST /api/v1/templates/t-cat/translations/kn/check": () => {
      checkedBy = "Dr. Priya";
      return { body: template(checkedBy) };
    },
  });
  open("/doctor/templates/t-cat");
  expect(await screen.findAllByText("Not yet checked by a native speaker")).toHaveLength(2);
  await userEvent.click(screen.getAllByRole("button", { name: "Mark as checked" })[0]!);
  expect(await screen.findByText(/Checked · marked by Dr\. Priya/)).toBeInTheDocument();
  expect(screen.getAllByText("Not yet checked by a native speaker")).toHaveLength(1);
  expect(calls.some((c) => c.method === "POST" && c.path.endsWith("/translations/kn/check"))).toBe(true);
});
