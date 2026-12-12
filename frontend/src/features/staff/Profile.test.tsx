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
const ME = {
  id: "u-priya",
  name: "Dr. Priya Raman",
  role: "doctor",
  hospital: "Vriksha Hospitals",
  title: "Dr.",
  designation: "consultant",
  designation_label: "Consultant",
  employee_id: "VH-JYN-1042",
  branch: JYN,
  department: "Ophthalmology",
  branches: [JYN],
  views: ["mine", "department"],
  can: ["prepare_discharge", "approve_send", "reply_remedy_close"],
};
const person = (id: string, name: string, label: string, extra = {}) => ({
  id,
  name,
  designation_label: label,
  employee_id: null,
  email: `${id}@hospital.example`,
  phone: "+91 90000 01002",
  branch: JYN.name,
  department: "Ophthalmology",
  ward: null,
  is_me: false,
  ...extra,
});
const BRANCH = {
  ...JYN,
  address: "No. 12, 9th Main Road, Jayanagar, Bengaluru",
  pin_code: "560011",
  phone: "+91 80 4000 1100",
  emergency_phone: "+91 80 4000 1199",
  beds: 220,
  kpme_reg_no: "KPME/BLR/2022/0412",
  kpme_valid_until: null,
  hfr_id: "IN2910000001",
  nabh_cert_no: "H-2020-0640",
  nabh_level: "Full",
  nabh_valid_until: "2027-05-31",
  departments: [{ id: "d1", name: "Ophthalmology", phone: "+91 80 4000 1130" }],
  wards: [
    {
      id: "w1",
      name: "Ward 3B, Eye and ENT",
      floor: "3rd floor",
      phone: "+91 80 4000 1132",
      department_id: "d1",
    },
  ],
};
const PROFILE = {
  me: {
    id: "u-priya",
    name: "Dr. Priya Raman",
    designation: "consultant",
    designation_label: "Consultant",
    employee_id: "VH-JYN-1042",
    email: "priya@hospital.example",
    phone: "+91 90000 01042",
    qualifications: "MBBS, MS (Ophthalmology)",
    council: "Karnataka Medical Council",
    registration_no: "KMC-56789",
    registration_year: 2014,
    registration_verified_at: "2026-11-01T09:00:00Z",
    registration_verified_by: "Dr. Suresh Kulkarni",
    active: true,
    assignments: [
      {
        branch: JYN.name,
        department: "Ophthalmology",
        ward: null,
        designation_label: "Consultant",
        is_primary: true,
        reports_to: "Dr. Meera Iyer",
        note: null,
      },
    ],
  },
  title: "Dr.",
  specialty: "Cataract and glaucoma",
  hpr_id: null,
  joined_at: "2021-06-01T00:00:00Z",
  hospital: "Vriksha Hospitals",
  legal_name: "Vriksha Healthcare Pvt. Ltd.",
  branches: [BRANCH],
  other_branches: [],
  teams: [
    {
      kind: "department",
      name: "Ophthalmology",
      branch: JYN.name,
      phone: "+91 80 4000 1130",
      floor: null,
      head: "Dr. Meera Iyer",
      people: [
        person("u-meera", "Dr. Meera Iyer", "Head of department"),
        person("u-priya", "Dr. Priya Raman", "Consultant", { is_me: true }),
      ],
    },
  ],
  reports_to: [person("u-meera", "Dr. Meera Iyer", "Head of department")],
  direct_reports: [person("u-arjun", "Dr. Arjun Shetty", "Resident")],
};

afterEach(() => vi.unstubAllGlobals());

test("the profile circle opens my record, team, hospital and the branch directory", async () => {
  const changed: unknown[] = [];
  fakeApi({
    "GET /api/v1/auth/me": () => ({ body: ME }),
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
    "GET /api/v1/reports": () => ({ body: [] }),
    "GET /api/v1/org/me": () => ({ body: PROFILE }),
    "GET /api/v1/org/directory": () => ({
      body: [
        person("u-rahul", "Dr. Rahul Menon", "Consultant", {
          department: "General Surgery",
        }),
        ...PROFILE.teams[0]!.people,
      ],
    }),
    "POST /api/v1/auth/password": (body) => {
      changed.push(body);
      return { status: 204, body: null };
    },
  });
  const router = createMemoryRouter(routes, { initialEntries: ["/doctor"] });
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  // A real hospital deploy shows no demo controls.
  await screen.findAllByRole("link", { name: "My profile" });
  expect(
    screen.queryByRole("button", { name: /Reset demo/ }),
  ).not.toBeInTheDocument();

  await userEvent.click(
    screen.getAllByRole("link", { name: "My profile" })[0]!,
  );
  expect(
    await screen.findByRole("heading", { name: "Dr. Priya Raman" }),
  ).toBeInTheDocument();
  expect(screen.getByText(/by Dr\. Suresh Kulkarni/)).toBeInTheDocument();
  expect(screen.getByText("KMC-56789 (2014)")).toBeInTheDocument();

  await userEvent.click(screen.getByRole("tab", { name: "My team" }));
  expect(screen.getByText("I report to")).toBeInTheDocument();
  expect(screen.getByText("Dr. Arjun Shetty")).toBeInTheDocument();
  expect(screen.getByText(/Head: Dr\. Meera Iyer/)).toBeInTheDocument();

  await userEvent.click(screen.getByRole("tab", { name: "Hospital" }));
  expect(screen.getByText("+91 80 4000 1199")).toBeInTheDocument();
  expect(screen.getByText(/H-2020-0640/)).toBeInTheDocument();

  await userEvent.click(screen.getByRole("tab", { name: "Directory" }));
  expect(await screen.findByText("Dr. Rahul Menon")).toBeInTheDocument();
  await userEvent.type(screen.getByLabelText("Search staff"), "surgery");
  expect(screen.queryByText("Dr. Meera Iyer")).not.toBeInTheDocument();

  await userEvent.click(screen.getByRole("tab", { name: "My record" }));
  await userEvent.type(
    screen.getByLabelText("Current password"),
    "old-password-1",
  );
  await userEvent.type(
    screen.getByLabelText(/^New password \(/),
    "brand-new-pass-1",
  );
  await userEvent.type(
    screen.getByLabelText("New password again"),
    "brand-new-pass-1",
  );
  await userEvent.click(
    screen.getByRole("button", { name: "Change password" }),
  );
  await vi.waitFor(() =>
    expect(changed).toEqual([
      { current_password: "old-password-1", new_password: "brand-new-pass-1" },
    ]),
  );
});
