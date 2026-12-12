import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { afterEach, vi } from "vitest";
import { fakeApi } from "@/test/fakeApi";
import { CaseRecordPage } from "./CaseRecordPage";

const LAYOUT = [
  {
    title: "Patient",
    audience: "patient",
    fields: [
      { path: "patient_name", label: "Patient name", kind: "text" },
      { path: "preferred_language", label: "Card language", kind: "text" },
    ],
  },
  {
    title: "History and allergies",
    audience: "patient",
    fields: [{ path: "allergies", label: "Allergies", kind: "list" }],
  },
  {
    title: "Discharge medicines",
    audience: "patient",
    fields: [
      {
        path: "discharge_medicines",
        label: "Discharge medicines",
        kind: "table",
        columns: [
          { path: "name", label: "Name", kind: "text" },
          { path: "dose", label: "Dose", kind: "text" },
        ],
      },
    ],
  },
  {
    title: "Hospital and episode",
    audience: "staff",
    fields: [{ path: "bed", label: "Bed", kind: "text" }],
  },
];

const record = (extra: Record<string, unknown> = {}) => ({
  id: "r1",
  upload_id: "u1",
  status: "draft",
  record: {
    patient_name: "Ramesh Kumar",
    preferred_language: null,
    allergies: null,
    discharge_medicines: [{ name: "Metformin", dose: null }],
    bed: "12",
  },
  provenance: { patient_name: 1, "discharge_medicines[0]": 3, bed: "typed" },
  unclear_fields: ["discharge_medicines[0].dose"],
  required_missing: ["allergies", "discharge_medicines[0].dose"],
  hints: {
    "discharge_medicines[0].dose":
      "Metformin: the dose was not found on any page. Check it.",
  },
  pages: [
    {
      id: "p1",
      n: 1,
      kind: "image",
      content_type: "image/jpeg",
      status: "read",
      size: 1,
      error: null,
      has_file: true,
    },
    {
      id: "p3",
      n: 3,
      kind: "image",
      content_type: "image/jpeg",
      status: "read",
      size: 1,
      error: null,
      has_file: true,
    },
  ],
  discharge_id: null,
  approved_at: null,
  photos_deleted_at: null,
  updated_at: "2026-12-12T10:00:00Z",
  ...extra,
});

afterEach(() => vi.unstubAllGlobals());

function renderPage() {
  const router = createMemoryRouter(
    [
      { path: "/doctor/case-records/:recordId", element: <CaseRecordPage /> },
      { path: "/doctor/discharge/new", element: <p>discharge review</p> },
    ],
    { initialEntries: ["/doctor/case-records/r1"] },
  );
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

test("patient fields come first, unclear ones are yellow, and a page chip opens the photo", async () => {
  fakeApi({
    "GET /api/v1/case-records/layout": () => ({ body: LAYOUT }),
    "GET /api/v1/case-records/:id": () => ({ body: record() }),
    "GET /api/v1/discharges/templates": () => ({ body: [] }),
  });
  renderPage();
  expect(
    await screen.findByRole("heading", { name: "Ramesh Kumar" }),
  ).toBeInTheDocument();
  const titles = screen.getAllByText(
    /^(Patient|History and allergies|Discharge medicines|Hospital and episode)$/,
    { selector: "span" },
  );
  expect(titles.map((t) => t.textContent)).toEqual([
    "Patient",
    "History and allergies",
    "Discharge medicines",
    "Hospital and episode",
  ]);
  expect(screen.getByText(/Staff only/)).toBeInTheDocument();
  expect(screen.getByText(/1 field needs filling/)).toBeInTheDocument();
  const dose = screen.getByLabelText("Dose");
  expect(dose.className).toMatch(/amber/);
  expect(
    screen.getByText(/dose was not found on any page/),
  ).toBeInTheDocument();
  expect(screen.getByText("typed")).toBeInTheDocument();

  await userEvent.click(screen.getByRole("button", { name: "Show page 3" }));
  const panel = screen.getByRole("dialog", { name: "Page 3" });
  expect(within(panel).getByAltText("Page 3")).toHaveAttribute(
    "src",
    "/api/v1/uploads/u1/pages/3?v=p3",
  );
});

test("typed edits save one field by its path; none known allergies; then the card is made", async () => {
  let current = record();
  const calls = fakeApi({
    "GET /api/v1/case-records/layout": () => ({ body: LAYOUT }),
    "GET /api/v1/case-records/:id": () => ({ body: current }),
    "GET /api/v1/discharges/templates": () => ({ body: [] }),
    "PATCH /api/v1/case-records/:id": (body) => {
      current = record({ unclear_fields: [], required_missing: [], hints: {} });
      return {
        body: {
          ...current,
          record: { ...current.record, ...(body as object) },
        },
      };
    },
    "POST /api/v1/case-records/:id/to-discharge": () => ({
      body: {
        discharge: {
          id: "d9",
          status: "draft",
          card: {},
          unclear_fields: [],
          hints: {},
        },
        read: {},
      },
    }),
  });
  const router = renderPage();
  const dose = await screen.findByLabelText("Dose");
  await userEvent.type(dose, "1 tab");
  await userEvent.tab();
  await waitFor(() =>
    expect(calls.find((c) => c.method === "PATCH")?.body).toEqual({
      "discharge_medicines[0].dose": "1 tab",
    }),
  );

  await userEvent.click(
    screen.getByRole("button", { name: "The patient has none" }),
  );
  await waitFor(() =>
    expect(calls.filter((c) => c.method === "PATCH").at(-1)?.body).toEqual({
      allergies: [],
    }),
  );

  await userEvent.click(
    screen.getByRole("button", { name: /Make the care card/ }),
  );
  expect(await screen.findByText("discharge review")).toBeInTheDocument();
  expect(router.state.location.search).toBe("?draft=d9");
});

test("a refused hand-off says why and marks the fields", async () => {
  fakeApi({
    "GET /api/v1/case-records/layout": () => ({ body: LAYOUT }),
    "GET /api/v1/case-records/:id": () => ({
      body: record({ required_missing: [], unclear_fields: [], hints: {} }),
    }),
    "GET /api/v1/discharges/templates": () => ({ body: [] }),
    "POST /api/v1/case-records/:id/to-discharge": () => ({
      status: 422,
      body: {
        error: {
          code: "language_needed",
          message: "Choose the language the patient wants the card in.",
          details: { fields: ["preferred_language"] },
        },
      },
    }),
  });
  renderPage();
  await userEvent.click(
    await screen.findByRole("button", { name: /Make the care card/ }),
  );
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Choose the language",
  );
  expect(screen.getByLabelText("Card language").className).toMatch(/amber/);
});

test("a typed or spoken change is proposed as before/after and saved only on Apply", async () => {
  const calls = fakeApi({
    "GET /api/v1/case-records/layout": () => ({ body: LAYOUT }),
    "GET /api/v1/case-records/:id": () => ({
      body: record({ record: { ...record().record, allergies: [] } }),
    }),
    "GET /api/v1/discharges/templates": () => ({ body: [] }),
    "POST /api/v1/case-records/:id/voice-edit": () => ({
      body: {
        changes: [
          {
            op: "add",
            path: "allergies",
            value: "sulfa",
            before: [],
            after: ["sulfa"],
          },
        ],
        not_understood: null,
        dropped: [],
      },
    }),
    "POST /api/v1/case-records/:id/apply": () => ({
      body: record({ record: { ...record().record, allergies: ["sulfa"] } }),
    }),
  });
  renderPage();
  await screen.findByRole("heading", { name: "Ramesh Kumar" });
  expect(
    screen.getByRole("button", { name: "Say a change to the record" }),
  ).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Type a change" }));
  const panelInput = screen.getByLabelText("Type a change");
  await userEvent.type(panelInput, "add allergy to sulfa");
  await userEvent.click(screen.getByRole("button", { name: "Check" }));
  const panel = await screen.findByRole("dialog", { name: "Proposed changes" });
  expect(within(panel).getByText("sulfa")).toBeInTheDocument();
  expect(calls.some((c) => c.path.endsWith("/apply"))).toBe(false);
  await userEvent.click(
    within(panel).getByRole("button", { name: /Apply change/ }),
  );
  await waitFor(() =>
    expect(calls.find((c) => c.path.endsWith("/apply"))?.body).toEqual({
      changes: [{ op: "add", path: "allergies", value: "sulfa" }],
    }),
  );
});
