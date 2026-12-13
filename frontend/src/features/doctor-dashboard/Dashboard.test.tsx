import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { afterEach, vi } from "vitest";
import { routes } from "@/app/routes";
import { fakeApi } from "@/test/fakeApi";

const row = (id: string, name: string, status: string) => ({
  id,
  status,
  patient_name: name,
  age: 60,
  language: "kn",
  template_name: "Cataract surgery",
  discharged_on: "2026-11-26",
  recovery_day: 3,
  approved_at: null,
  new_reports: 0,
  latest_report_id: null,
  latest_report_type: null,
});
const ELEVEN_DAYS_AGO = new Date(
  Date.now() - 11 * 86_400_000 - 60_000,
).toISOString();
const PATIENTS = [
  {
    ...row("d-1", "Murugan", "alert"),
    alert_since: ELEVEN_DAYS_AGO,
    alert_report_id: "r-9",
    alert_opened: false,
    alert_escalated_to: "ward",
  },
  row("d-2", "Ramesh", "sent"),
  row("d-3", "Draft Person", "draft"),
];

function server(reports: unknown[] = [], patients = PATIENTS) {
  const statuses: (string | null)[] = [];
  fakeApi({
    "GET /api/v1/health": () => ({
      body: { status: "ok", mode: "demo", version: "0.1.0" },
    }),
    "GET /api/v1/system/status": () => ({
      body: { mode: "demo", key_not_set: false, providers: [] },
    }),
    "GET /api/v1/reports": () => ({ body: reports }),
    "GET /api/v1/discharges": (_b, url) => {
      const status = url.searchParams.get("status");
      statuses.push(status);
      return { body: patients.filter((p) => !status || p.status === status) };
    },
  });
  return statuses;
}

function open(path: string) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <RouterProvider
        router={createMemoryRouter(routes, { initialEntries: [path] })}
      />
    </QueryClientProvider>,
  );
}

afterEach(() => vi.unstubAllGlobals());

test("the tiles count patients at a glance and filter the list", async () => {
  const statuses = server();
  open("/doctor");
  const alerts = await screen.findByRole("button", { name: "Show alerts (1)" });
  // Active patients leaves drafts out.
  expect(screen.getByText("Active patients").previousSibling).toHaveTextContent(
    "2",
  );

  await userEvent.click(alerts);
  expect(alerts).toHaveClass("ring-2");
  expect(statuses).toContain("alert");
  const list = screen.getByRole("list", { name: "Patients" });
  expect(await within(list).findAllByRole("listitem")).toHaveLength(1);
  expect(within(list).getByText("Murugan")).toBeInTheDocument();
});

test("the sidebar shows the open alerts and keeps demo controls apart", async () => {
  server();
  open("/doctor");
  const nav = await screen.findByRole("navigation", { name: "Doctor" });
  expect(await within(nav).findByTitle("1 open alert")).toHaveTextContent("1");
  const demo = screen.getByRole("region", { name: "Demo controls" });
  expect(
    within(demo).getByRole("button", { name: /Simulate next day/ }),
  ).toBeInTheDocument();
  expect(
    within(demo).getByRole("button", { name: /Reset demo/ }),
  ).toBeInTheDocument();
});

test("an open alert stays in Needs attention, with how long it has waited, even with no new reports", async () => {
  server([]);
  open("/doctor");
  const list = await screen.findByRole("list", { name: "Open alerts" });
  expect(within(list).getByText("Murugan")).toBeInTheDocument();
  expect(within(list).getByText(/Waiting 11 days/)).toBeInTheDocument();
  expect(within(list).getByText("Not opened yet")).toBeInTheDocument();
  expect(within(list).getByText("Escalated to the ward")).toBeInTheDocument();
  expect(within(list).getByRole("link")).toHaveAttribute(
    "href",
    "/doctor/reports/r-9",
  );
  expect(screen.queryByText(/All caught up/)).not.toBeInTheDocument();
});

test("with no new reports and no open alerts the inbox says all caught up", async () => {
  server(
    [],
    PATIENTS.filter((p) => p.status !== "alert"),
  );
  open("/doctor");
  expect(await screen.findByText(/All caught up/)).toBeInTheDocument();
});

test("an episode past its follow-up offers to close, and asks before closing", async () => {
  const closed: string[] = [];
  fakeApi({
    "GET /api/v1/health": () => ({
      body: { status: "ok", mode: "demo", version: "0.1.0" },
    }),
    "GET /api/v1/system/status": () => ({
      body: { mode: "demo", key_not_set: false, providers: [] },
    }),
    "GET /api/v1/reports": () => ({ body: [] }),
    "GET /api/v1/discharges": () => ({
      body: [
        {
          ...row("d-5", "Sunita", "understood"),
          recovery_day: 16,
          ready_to_close: true,
        },
      ],
    }),
    "POST /api/v1/discharges/:id/close": (_b, url) => {
      closed.push(url.pathname);
      return { body: { outcome: "closed" } };
    },
  });
  open("/doctor");
  expect(
    await screen.findByText(/Past the follow-up visit, nothing open/),
  ).toBeInTheDocument();
  await userEvent.click(
    screen.getByRole("button", { name: "Close care episode" }),
  );
  expect(closed).toEqual([]); // asks first
  await userEvent.click(screen.getByRole("button", { name: "Yes, close it" }));
  await vi.waitFor(() =>
    expect(closed).toEqual(["/api/v1/discharges/d-5/close"]),
  );
});

test("a patient whose care days are over can be removed, after asking", async () => {
  const removed: string[] = [];
  let list = [
    { ...row("d-6", "Lakshmi", "closed"), recovery_day: 30, can_remove: true },
    row("d-7", "Ramesh", "sent"),
  ];
  fakeApi({
    "GET /api/v1/health": () => ({
      body: { status: "ok", mode: "demo", version: "0.1.0" },
    }),
    "GET /api/v1/system/status": () => ({
      body: { mode: "demo", key_not_set: false, providers: [] },
    }),
    "GET /api/v1/reports": () => ({ body: [] }),
    "GET /api/v1/discharges": () => ({ body: list }),
    "POST /api/v1/discharges/:id/remove": (_b, url) => {
      removed.push(url.pathname);
      list = list.filter((d) => d.id !== "d-6");
      return { body: { outcome: "removed", discharge_status: "closed" } };
    },
  });
  open("/doctor");
  const buttons = await screen.findAllByRole("button", { name: "Remove patient" });
  expect(buttons).toHaveLength(1); // only Lakshmi; Ramesh's care is still running
  await userEvent.click(buttons[0]!);
  expect(removed).toEqual([]); // asks first
  expect(screen.getByText(/The\s+hospital keeps everything/)).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Yes, remove" }));
  await vi.waitFor(() => expect(removed).toEqual(["/api/v1/discharges/d-6/remove"]));
  await vi.waitFor(() => expect(screen.queryByText("Lakshmi")).not.toBeInTheDocument());
});

test("a draft opens again where it was left", async () => {
  server();
  open("/doctor");
  const go = await screen.findByRole("link", { name: "Continue the draft for Draft Person" });
  expect(go).toHaveAttribute("href", "/doctor/discharge/new?draft=d-3");
  expect(screen.getByRole("link", { name: "Draft Person" })).toHaveAttribute(
    "href",
    "/doctor/discharge/new?draft=d-3",
  );
});

test("a draft can be deleted from the list, after asking", async () => {
  const deleted: string[] = [];
  let list = [row("d-3", "Draft Person", "draft"), row("d-2", "Ramesh", "sent")];
  fakeApi({
    "GET /api/v1/health": () => ({
      body: { status: "ok", mode: "demo", version: "0.1.0" },
    }),
    "GET /api/v1/system/status": () => ({
      body: { mode: "demo", key_not_set: false, providers: [] },
    }),
    "GET /api/v1/reports": () => ({ body: [] }),
    "GET /api/v1/discharges": () => ({ body: list }),
    "DELETE /api/v1/discharges/:id": (_b, url) => {
      deleted.push(url.pathname);
      list = list.filter((d) => d.id !== "d-3");
      return { status: 204, body: null };
    },
  });
  open("/doctor");
  const buttons = await screen.findAllByRole("button", { name: /Delete the draft for/ });
  expect(buttons).toHaveLength(1); // only the draft; Ramesh was sent
  await userEvent.click(buttons[0]!);
  expect(deleted).toEqual([]); // asks first
  await userEvent.click(screen.getByRole("button", { name: "Yes, delete" }));
  await vi.waitFor(() => expect(deleted).toEqual(["/api/v1/discharges/d-3"]));
  await vi.waitFor(() => expect(screen.queryByText("Draft Person")).not.toBeInTheDocument());
});
