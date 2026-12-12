import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { afterEach, vi } from "vitest";
import { routes } from "@/app/routes";
import { fakeApi } from "@/test/fakeApi";

const JYN = {
  id: "b1",
  name: "Vriksha Hospitals, Jayanagar",
  short_code: "JYN",
};
const SUPER = {
  id: "u-ms",
  name: "Dr. Suresh Rao",
  role: "admin",
  hospital: "Vriksha Hospitals",
  title: "Dr.",
  designation: "medical_superintendent",
  designation_label: "Medical superintendent",
  branch: JYN,
  branches: [JYN],
  views: ["branch"],
  can: ["invite_staff", "verify_registration", "view_branch"],
};
const ARJUN = {
  id: "u-arjun",
  name: "Dr. Arjun Menon",
  title: "Dr.",
  email: "arjun@hospital.example",
  employee_id: "VH-JYN-1077",
  role: "doctor",
  designation: "resident",
  designation_label: "Resident",
  active: true,
  council: "Karnataka Medical Council",
  registration_no: "KMC-12345",
  registration_verified_at: null,
  registration_verified_by: null,
  assignments: [
    {
      branch: JYN.name,
      department: "Ophthalmology",
      ward: null,
      designation: "resident",
      is_primary: true,
    },
  ],
};

function open() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const router = createMemoryRouter(routes, {
    initialEntries: ["/doctor/staff"],
  });
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

afterEach(() => vi.unstubAllGlobals());

test("a superintendent sees a registration to check, and checks it", async () => {
  let verified = false;
  fakeApi({
    "GET /api/v1/auth/me": () => ({ body: SUPER }),
    "GET /api/v1/auth/options": () => ({
      body: { demo_login: false, signup: false },
    }),
    "GET /api/v1/health": () => ({
      body: { status: "ok", mode: "demo", version: "0.1.0" },
    }),
    "GET /api/v1/system/status": () => ({
      body: { mode: "demo", key_not_set: false, providers: [] },
    }),
    "GET /api/v1/discharges": () => ({ body: [] }),
    "GET /api/v1/org": () => ({
      body: { id: "h", name: "Vriksha Hospitals", branches: [] },
    }),
    "GET /api/v1/org/invites": () => ({ body: [] }),
    "GET /api/v1/org/staff": () => ({
      body: [
        verified
          ? {
              ...ARJUN,
              registration_verified_at: "2026-12-12T09:00:00Z",
              registration_verified_by: "Dr. Suresh Rao",
            }
          : ARJUN,
      ],
    }),
    "POST /api/v1/org/staff/u-arjun/verify": () => {
      verified = true;
      return {
        body: { ...ARJUN, registration_verified_at: "2026-12-12T09:00:00Z" },
      };
    },
  });
  open();
  expect(
    await screen.findByText("1 registration to check."),
  ).toBeInTheDocument();
  expect(screen.getByText("not checked yet")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: /Staff/ })).toBeInTheDocument();

  await userEvent.click(
    screen.getByRole("button", { name: /Registration checked/ }),
  );
  expect(
    await screen.findByText(/checked by Dr\. Suresh Rao/),
  ).toBeInTheDocument();
  expect(
    screen.queryByText("1 registration to check."),
  ).not.toBeInTheDocument();
});
