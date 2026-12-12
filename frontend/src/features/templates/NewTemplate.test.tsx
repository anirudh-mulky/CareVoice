import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { afterEach, vi } from "vitest";
import { routes } from "@/app/routes";
import { fakeApi } from "@/test/fakeApi";
import { removeRecognition } from "@/test/fakeSpeech";

const DRAFT = {
  template: {
    name: "knee replacement",
    medicines: [{ name: "Paracetamol", dose: null, frequency: "twice daily", duration_days: 5 }],
    dos: ["Walk with support every day."],
    donts: ["Do not kneel for 6 weeks."],
    red_flags: [{ id: "rf_fever", label_en: "fever" }],
    minor_symptoms: [{ id: "ms_swelling", symptom_en: "mild swelling", remedy_en: "keep the leg raised" }],
    reminders: [{ day: 2, time: "09:00", message_en: "do the knee exercises" }],
    follow_up_day: 14,
    unclear_fields: [],
  },
  source: "rules",
  needs_review: false,
};

function server() {
  return fakeApi({
    "GET /api/v1/health": () => ({ body: { status: "ok", mode: "demo", version: "0.1.0" } }),
    "GET /api/v1/system/status": () => ({ body: { mode: "demo", key_not_set: false, providers: [] } }),
    "GET /api/v1/discharges": () => ({ body: [] }),
    "GET /api/v1/templates": () => ({ body: [] }),
    "POST /api/v1/templates/extract": () => ({ body: DRAFT }),
    "POST /api/v1/templates": (body) => ({
      status: 201,
      body: {
        ...(body as object),
        id: "t-new",
        version: 1,
        versions: [1],
        languages: ["en"],
        translations: {},
        created_at: "2026-11-29T10:00:00Z",
      },
    }),
    "GET /api/v1/templates/t-new": () => ({
      body: {
        ...DRAFT.template,
        name: "Knee replacement",
        condition: "Knee replacement",
        id: "t-new",
        version: 1,
        versions: [1],
        languages: ["en"],
        translations: {},
        created_at: "2026-11-29T10:00:00Z",
        red_flags: [{ id: "rf_fever", label_en: "Fever", keywords: {}, concepts: [] }],
        minor_symptoms: [],
      },
    }),
  });
}

function open(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={createMemoryRouter(routes, { initialEntries: [path] })} />
    </QueryClientProvider>,
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
  removeRecognition();
});

test("the templates page offers a new template", async () => {
  server();
  open("/doctor/templates");
  expect(await screen.findByRole("link", { name: /New template/ })).toHaveAttribute("href", "/doctor/templates/new");
});

test("a dictated template is checked, a missing dose blocks saving, then it saves", async () => {
  const calls = server();
  removeRecognition(); // no mic in tests: type instead
  open("/doctor/templates/new");
  await userEvent.type(await screen.findByRole("textbox"), "Template for knee replacement{Enter}");

  // Name and condition both start from what was dictated.
  expect(await screen.findAllByDisplayValue("Knee replacement", undefined, { timeout: 3000 })).toHaveLength(2);
  expect(screen.getByLabelText("Warning sign 1")).toHaveValue("Fever");
  expect(screen.getByLabelText("Medicine 1 how often")).toHaveValue("twice daily");

  await userEvent.click(screen.getByRole("button", { name: /Save template/ }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Add the dose and how often for Paracetamol.");
  expect(calls.some((c) => c.method === "POST" && c.path === "/api/v1/templates")).toBe(false);

  await userEvent.type(screen.getByLabelText("Medicine 1 dose"), "500 mg");
  await userEvent.click(screen.getByRole("button", { name: /Save template/ }));
  const saved = await vi.waitFor(() => {
    const call = calls.find((c) => c.method === "POST" && c.path === "/api/v1/templates");
    if (!call) throw new Error("not saved yet");
    return call.body as { red_flags: { id: string; label_en: string }[]; medicines: { dose: string }[]; name: string };
  });
  expect(saved.name).toBe("Knee replacement");
  expect(saved.medicines[0]?.dose).toBe("500 mg");
  expect(saved.red_flags).toEqual([{ id: "rf_fever", label_en: "Fever" }]);
  expect(await screen.findByText(/saved\. It is ready for discharges/)).toBeInTheDocument();
});

const CATARACT = {
  id: "t-cat",
  version: 1,
  versions: [1],
  name: "Cataract surgery",
  condition: "Cataract",
  medicines: [{ name: "Moxifloxacin", dose: "1 drop", frequency: "4 times a day", duration_days: 7 }],
  dos: ["Wear the eye shield"],
  donts: ["Do not rub the eye"],
  red_flags: [
    { id: "rf_vision", label_en: "Sudden loss of vision", keywords: { kn: ["ಕಾಣಿಸುತ್ತಿಲ್ಲ"] }, concepts: ["vision_loss"] },
    { id: "rf_redness", label_en: "Increasing redness", keywords: { kn: ["ಕೆಂಪು"] }, concepts: ["redness"] },
  ],
  minor_symptoms: [],
  reminders: [],
  follow_up_day: 7,
  languages: ["en", "kn"],
  translations: {},
  created_at: "2026-11-26T10:00:00Z",
};

test("a template can be edited and saved as its next version, keeping keywords that still fit", async () => {
  let saved: { id?: string; red_flags: { id: string; label_en: string; keywords?: object; concepts?: string[] }[] } | null = null;
  fakeApi({
    "GET /api/v1/health": () => ({ body: { status: "ok", mode: "demo", version: "0.1.0" } }),
    "GET /api/v1/system/status": () => ({ body: { mode: "demo", key_not_set: false, providers: [] } }),
    "GET /api/v1/discharges": () => ({ body: [] }),
    "GET /api/v1/templates/t-cat": () => ({ body: saved ? { ...CATARACT, version: 2, versions: [1, 2] } : CATARACT }),
    "POST /api/v1/templates": (body) => {
      saved = body as typeof saved;
      return { status: 201, body: { ...CATARACT, ...(body as object), version: 2, versions: [1, 2] } };
    },
  });
  open("/doctor/templates/t-cat");
  await userEvent.click(await screen.findByRole("link", { name: /Edit template/ }));

  expect(await screen.findByRole("heading", { name: "Edit Cataract surgery" })).toBeInTheDocument();
  const first = screen.getByLabelText("Warning sign 1");
  expect(first).toHaveValue("Sudden loss of vision");
  await userEvent.clear(screen.getByLabelText("Warning sign 2"));
  await userEvent.type(screen.getByLabelText("Warning sign 2"), "Redness that keeps getting worse");
  await userEvent.click(screen.getByRole("button", { name: "Save as version 2" }));

  expect(await screen.findByText(/Saved as version 2/)).toBeInTheDocument();
  expect(saved!.id).toBe("t-cat");
  const [vision, redness] = saved!.red_flags;
  expect(vision).toMatchObject({ id: "rf_vision", keywords: { kn: ["ಕಾಣಿಸುತ್ತಿಲ್ಲ"] }, concepts: ["vision_loss"] });
  // Reworded: same id, but its old keywords are dropped (an unmatched report goes to the doctor).
  expect(redness).toEqual({ id: "rf_redness", label_en: "Redness that keeps getting worse" });
});

test("an older version is read-only", async () => {
  fakeApi({
    "GET /api/v1/health": () => ({ body: { status: "ok", mode: "demo", version: "0.1.0" } }),
    "GET /api/v1/system/status": () => ({ body: { mode: "demo", key_not_set: false, providers: [] } }),
    "GET /api/v1/discharges": () => ({ body: [] }),
    "GET /api/v1/templates/t-cat": () => ({ body: { ...CATARACT, version: 1, versions: [1, 2] } }),
  });
  open("/doctor/templates/t-cat?version=1");
  expect(await screen.findByText("Older version (read-only)")).toBeInTheDocument();
  expect(screen.queryByRole("link", { name: /Edit template/ })).not.toBeInTheDocument();
});
