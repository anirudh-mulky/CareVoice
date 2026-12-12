import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { afterEach, vi } from "vitest";
import { routes } from "@/app/routes";
import { fakeApi } from "@/test/fakeApi";

const DR = (name: string) => ({
  id: "u1",
  name,
  role: "doctor",
  hospital: "CareVoice Demo Hospital",
});
const PEOPLE = [
  {
    key: "dr-priya",
    name: "Dr. Priya Raman",
    designation_label: "Consultant",
    where: "Ophthalmology",
    branch: "Jayanagar",
  },
  {
    key: "nurse-anita",
    name: "Sr. Anita Kumar",
    designation_label: "Nurse in-charge",
    where: "Ward 3B, Eye and ENT",
    branch: "Jayanagar",
  },
];

const logins: string[] = [];
const demoAs: (string | null)[] = [];

/** A fake backend with a real-looking session: /auth/me is 401 until someone signs in. */
function server(options = { demo_login: true, signup: true }) {
  let me: ReturnType<typeof DR> | null = null;
  return fakeApi({
    "GET /api/v1/auth/demo-people": () =>
      options.demo_login
        ? { body: PEOPLE }
        : { status: 404, body: { error: { code: "not_found" } } },
    "GET /api/v1/auth/options": () => ({ body: options }),
    "GET /api/v1/auth/me": () =>
      me
        ? { body: me }
        : { status: 401, body: { error: { code: "not_signed_in" } } },
    "POST /api/v1/auth/login": (body) => {
      const b = body as { login: string; password: string };
      logins.push(b.login);
      if (b.password !== "secret123") {
        return {
          status: 401,
          body: {
            error: {
              code: "wrong_login",
              message: "That email and password don't match.",
            },
          },
        };
      }
      me = DR("Dr. Priya");
      return { body: me };
    },
    "POST /api/v1/auth/signup": (body) => {
      me = DR((body as { name: string }).name);
      return { status: 201, body: me };
    },
    "POST /api/v1/auth/demo": (_body, url) => {
      demoAs.push(url.searchParams.get("person"));
      me = { ...DR("Dr. Priya Raman"), demo: true } as typeof me & {
        demo: boolean;
      };
      return { body: me };
    },
    "POST /api/v1/auth/logout": () => {
      me = null;
      return { status: 204, body: null };
    },
    "GET /api/v1/health": () => ({
      body: { status: "ok", mode: "demo", version: "0.1.0" },
    }),
    "GET /api/v1/system/status": () => ({
      body: { mode: "demo", key_not_set: false, providers: [] },
    }),
    "GET /api/v1/discharges": () => ({ body: [] }),
    "GET /api/v1/reports": () => ({ body: [] }),
    "GET /api/v1/demo/patient-links": () => ({ body: [] }),
  });
}

function open(path: string) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

afterEach(() => {
  localStorage.clear();
  vi.unstubAllGlobals();
});

test("staff sign in with work email or employee ID; the password is never stored", async () => {
  server();
  const router = open("/login");
  await userEvent.click(
    await screen.findByRole("button", { name: /^Sign in/ }),
  );
  expect(screen.getByRole("alert")).toHaveTextContent(
    "Enter your work email or employee ID",
  );

  await userEvent.type(
    screen.getByLabelText("Work email or employee ID"),
    "VH-JYN-1042",
  );
  await userEvent.type(screen.getByLabelText("Password"), "wrong-one");
  await userEvent.click(screen.getByRole("button", { name: /^Sign in/ }));
  expect(
    await screen.findByText("That email and password don't match."),
  ).toBeInTheDocument();
  expect(router.state.location.pathname).toBe("/login");

  await userEvent.clear(screen.getByLabelText("Password"));
  await userEvent.type(screen.getByLabelText("Password"), "secret123");
  await userEvent.click(screen.getByRole("button", { name: /^Sign in/ }));

  await vi.waitFor(
    () => expect(router.state.location.pathname).toBe("/doctor"),
    { timeout: 3000 },
  );
  expect(
    await screen.findByText("Welcome back, Dr. Priya."),
  ).toBeInTheDocument();
  expect(logins.at(-1)).toBe("VH-JYN-1042");
  // The session is an HTTP-only cookie: nothing about it is kept in the browser's storage.
  expect(JSON.stringify({ ...localStorage })).not.toContain("secret123");
});

test("a patient signs in with their mobile number and a code", async () => {
  server();
  const router = open("/login?role=patient");
  await userEvent.type(await screen.findByLabelText("Mobile number"), "12345");
  await userEvent.click(screen.getByRole("button", { name: /Send code/ }));
  expect(screen.getByRole("alert")).toHaveTextContent("10-digit");

  await userEvent.clear(screen.getByLabelText("Mobile number"));
  await userEvent.type(screen.getByLabelText("Mobile number"), "9845012345");
  await userEvent.click(screen.getByRole("button", { name: /Send code/ }));
  await userEvent.type(
    await screen.findByLabelText(/Code sent to \+91 98450 12345/),
    "123456",
  );
  await userEvent.click(screen.getByRole("button", { name: /^Sign in/ }));

  await vi.waitFor(() =>
    expect(router.state.location.pathname).toBe("/patient"),
  );
  expect(localStorage.getItem("carevoice.mock-session")).not.toContain(
    "123456",
  );
});

test("a doctor signs up and the sidebar greets them; signing out returns to sign-in", async () => {
  server();
  const router = open("/signup");
  await userEvent.type(await screen.findByLabelText("Full name"), "Anita Rao");
  await userEvent.type(screen.getByLabelText("Hospital"), "City Eye Hospital");
  await userEvent.type(screen.getByLabelText("Work email"), "anita@cityeye.in");
  await userEvent.type(screen.getByLabelText(/^Password/), "short");
  await userEvent.click(screen.getByRole("button", { name: /Create account/ }));
  expect(screen.getByRole("alert")).toHaveTextContent("at least 8 characters");

  await userEvent.type(screen.getByLabelText(/^Password/), "enough-now");
  await userEvent.click(screen.getByRole("checkbox"));
  await userEvent.click(screen.getByRole("button", { name: /Create account/ }));

  expect(
    await screen.findByText("Dr. Anita Rao", undefined, { timeout: 3000 }),
  ).toBeInTheDocument();
  // The welcome survives the move to the doctor screen.
  expect(
    await screen.findByText("Account created. Welcome, Dr. Anita Rao."),
  ).toBeInTheDocument();
  expect(screen.getAllByText("CareVoice Demo Hospital").length).toBeGreaterThan(
    0,
  );

  await userEvent.click(screen.getByRole("button", { name: "Sign out" }));
  await vi.waitFor(() => expect(router.state.location.pathname).toBe("/login"));
});

test("the demo lists hospital staff by branch; one click signs in as that person", async () => {
  server();
  const router = open("/login?role=doctor");
  expect(await screen.findByText("Jayanagar")).toBeInTheDocument();
  await userEvent.click(
    screen.getByRole("button", { name: /Sr\. Anita Kumar/ }),
  );
  await vi.waitFor(() =>
    expect(router.state.location.pathname).toBe("/doctor"),
  );
  expect(demoAs.at(-1)).toBe("nurse-anita");
  expect(
    await screen.findByText("Signed in as Sr. Anita Kumar."),
  ).toBeInTheDocument();
});

test("the role switch moves between doctor and patient sign-in", async () => {
  server();
  open("/login");
  await userEvent.click(
    await screen.findByRole("button", { name: "Patient or carer" }),
  );
  expect(screen.getByLabelText("Mobile number")).toBeInTheDocument();
  expect(screen.getByText(/Got a link from the hospital/)).toBeInTheDocument();
});

test("the doctor app sends anyone not signed in to sign-in, then back where they were", async () => {
  server();
  const router = open("/doctor/templates");
  await vi.waitFor(() => expect(router.state.location.pathname).toBe("/login"));
  expect(router.state.location.search).toContain("next=%2Fdoctor%2Ftemplates");
});

test("a closed server hides the demo people and the sign-up link", async () => {
  server({ demo_login: false, signup: false });
  open("/login");
  expect(
    await screen.findByText(
      "New staff? Open the invite link your hospital sent you.",
    ),
  ).toBeInTheDocument();
  expect(
    screen.queryByText("Try as someone at the hospital"),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole("link", { name: "Create an account" }),
  ).not.toBeInTheDocument();
});

test("with sign-up closed, the sign-up page says to ask the hospital admin", async () => {
  server({ demo_login: false, signup: false });
  open("/signup");
  expect(
    await screen.findByRole("heading", {
      name: "Ask your hospital admin for an account",
    }),
  ).toBeInTheDocument();
  expect(screen.queryByLabelText(/password/i)).not.toBeInTheDocument();
});

test("a new doctor opens their invite link, sets a password and lands on the dashboard", async () => {
  const accepted: unknown[] = [];
  fakeApi({
    "GET /api/v1/auth/options": () => ({
      body: { demo_login: false, signup: false },
    }),
    "GET /api/v1/auth/invite/abc123": () => ({
      body: {
        name: "Dr. Nikhil Joshi",
        email: "nikhil@hospital.example",
        employee_id: "VH-JYN-1192",
        designation_label: "Resident",
        hospital: "Vriksha Hospitals",
        branch: "Vriksha Hospitals, Jayanagar",
        department: "Ophthalmology",
        ward: null,
        invited_by: "Dr. Suresh Rao",
        expires_at: "2026-12-15T10:00:00Z",
      },
    }),
    "POST /api/v1/auth/invite/abc123/accept": (body) => {
      accepted.push(body);
      return {
        body: { ...DR("Dr. Nikhil Joshi"), hospital: "Vriksha Hospitals" },
      };
    },
    "GET /api/v1/auth/me": () => ({ body: DR("Dr. Nikhil Joshi") }),
    "GET /api/v1/health": () => ({
      body: { status: "ok", mode: "demo", version: "0.1.0" },
    }),
    "GET /api/v1/system/status": () => ({
      body: { mode: "demo", key_not_set: false, providers: [] },
    }),
    "GET /api/v1/discharges": () => ({ body: [] }),
    "GET /api/v1/reports": () => ({ body: [] }),
  });
  const router = open("/join/abc123");
  expect(await screen.findByText("Dr. Suresh Rao")).toBeInTheDocument();
  expect(
    screen.getByText("VH-JYN-1192 or nikhil@hospital.example"),
  ).toBeInTheDocument();

  await userEvent.type(screen.getByLabelText(/New password/), "short");
  await userEvent.click(screen.getByRole("button", { name: /Set password/ }));
  expect(screen.getByRole("alert")).toHaveTextContent("at least 10");

  await userEvent.clear(screen.getByLabelText(/New password/));
  await userEvent.type(screen.getByLabelText(/New password/), "long-enough-1");
  await userEvent.type(screen.getByLabelText("Type it again"), "long-enough-1");
  await userEvent.click(screen.getByRole("button", { name: /Set password/ }));
  await vi.waitFor(() =>
    expect(router.state.location.pathname).toBe("/doctor"),
  );
  expect(accepted).toEqual([{ password: "long-enough-1" }]);
});

test("a used or expired invite link says to ask for a new one", async () => {
  fakeApi({
    "GET /api/v1/auth/options": () => ({
      body: { demo_login: false, signup: false },
    }),
    "GET /api/v1/auth/invite/old": () => ({
      status: 404,
      body: { error: { code: "invite_not_found" } },
    }),
  });
  open("/join/old");
  expect(
    await screen.findByRole("heading", { name: "This link has expired" }),
  ).toBeInTheDocument();
});
