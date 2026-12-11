import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { afterEach, vi } from "vitest";
import { routes } from "@/app/routes";
import { fakeApi } from "@/test/fakeApi";

const DR = (name: string) => ({ id: "u1", name, role: "doctor", hospital: "CareVoice Demo Hospital" });

/** A fake backend with a real-looking session: /auth/me is 401 until someone signs in. */
function server(options = { demo_login: true, signup: true }) {
  let me: ReturnType<typeof DR> | null = null;
  return fakeApi({
    "GET /api/v1/auth/options": () => ({ body: options }),
    "GET /api/v1/auth/me": () => (me ? { body: me } : { status: 401, body: { error: { code: "not_signed_in" } } }),
    "POST /api/v1/auth/login": (body) => {
      const b = body as { email: string; password: string };
      if (b.password !== "secret123") {
        return { status: 401, body: { error: { code: "wrong_login", message: "That email and password don't match." } } };
      }
      me = DR("Dr. Priya");
      return { body: me };
    },
    "POST /api/v1/auth/signup": (body) => {
      me = DR((body as { name: string }).name);
      return { status: 201, body: me };
    },
    "POST /api/v1/auth/demo": () => {
      me = { ...DR("Dr. Priya"), demo: true } as typeof me & { demo: boolean };
      return { body: me };
    },
    "POST /api/v1/auth/logout": () => {
      me = null;
      return { status: 204, body: null };
    },
    "GET /api/v1/health": () => ({ body: { status: "ok", mode: "demo", version: "0.1.0" } }),
    "GET /api/v1/system/status": () => ({ body: { mode: "demo", key_not_set: false, providers: [] } }),
    "GET /api/v1/discharges": () => ({ body: [] }),
    "GET /api/v1/reports": () => ({ body: [] }),
    "GET /api/v1/demo/patient-links": () => ({ body: [] }),
  });
}

function open(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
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

test("a doctor signs in with email and password; the password is never stored", async () => {
  server();
  const router = open("/login");
  await userEvent.click(await screen.findByRole("button", { name: /^Sign in/ }));
  expect(screen.getByRole("alert")).toHaveTextContent("Enter your work email.");

  await userEvent.type(screen.getByLabelText("Work email"), "priya@hospital.in");
  await userEvent.type(screen.getByLabelText("Password"), "wrong-one");
  await userEvent.click(screen.getByRole("button", { name: /^Sign in/ }));
  expect(await screen.findByText("That email and password don't match.")).toBeInTheDocument();
  expect(router.state.location.pathname).toBe("/login");

  await userEvent.clear(screen.getByLabelText("Password"));
  await userEvent.type(screen.getByLabelText("Password"), "secret123");
  await userEvent.click(screen.getByRole("button", { name: /^Sign in/ }));

  await vi.waitFor(() => expect(router.state.location.pathname).toBe("/doctor"), { timeout: 3000 });
  expect(await screen.findByText("Welcome back, Dr. Priya.")).toBeInTheDocument();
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
  await userEvent.type(await screen.findByLabelText(/Code sent to \+91 98450 12345/), "123456");
  await userEvent.click(screen.getByRole("button", { name: /^Sign in/ }));

  await vi.waitFor(() => expect(router.state.location.pathname).toBe("/patient"));
  expect(localStorage.getItem("carevoice.mock-session")).not.toContain("123456");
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

  expect(await screen.findByText("Dr. Anita Rao", undefined, { timeout: 3000 })).toBeInTheDocument();
  // The welcome survives the move to the doctor screen.
  expect(await screen.findByText("Account created. Welcome, Dr. Anita Rao.")).toBeInTheDocument();
  expect(screen.getAllByText("CareVoice Demo Hospital").length).toBeGreaterThan(0);

  await userEvent.click(screen.getByRole("button", { name: "Sign out" }));
  await vi.waitFor(() => expect(router.state.location.pathname).toBe("/login"));
});

test("the demo shortcut signs in as the demo doctor in one click", async () => {
  server();
  const router = open("/login?role=doctor");
  await userEvent.click(await screen.findByRole("button", { name: /Continue as demo doctor/ }));
  await vi.waitFor(() => expect(router.state.location.pathname).toBe("/doctor"));
  expect(await screen.findByText("Signed in as the demo doctor.")).toBeInTheDocument();
});

test("the role switch moves between doctor and patient sign-in", async () => {
  server();
  open("/login");
  await userEvent.click(await screen.findByRole("button", { name: "Patient or carer" }));
  expect(screen.getByLabelText("Mobile number")).toBeInTheDocument();
  expect(screen.getByText(/Got a link from the hospital/)).toBeInTheDocument();
});

test("the doctor app sends anyone not signed in to sign-in, then back where they were", async () => {
  server();
  const router = open("/doctor/templates");
  await vi.waitFor(() => expect(router.state.location.pathname).toBe("/login"));
  expect(router.state.location.search).toContain("next=%2Fdoctor%2Ftemplates");
});

test("a closed server hides the demo button and the sign-up link", async () => {
  server({ demo_login: false, signup: false });
  open("/login");
  expect(await screen.findByText("No account yet? Ask your hospital admin.")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /continue as demo/i })).not.toBeInTheDocument();
  expect(screen.queryByRole("link", { name: "Create an account" })).not.toBeInTheDocument();
});

test("with sign-up closed, the sign-up page says to ask the hospital admin", async () => {
  server({ demo_login: false, signup: false });
  open("/signup");
  expect(await screen.findByRole("heading", { name: "Ask your hospital admin for an account" })).toBeInTheDocument();
  expect(screen.queryByLabelText(/password/i)).not.toBeInTheDocument();
});
