import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { afterEach, vi } from "vitest";
import { routes } from "@/app/routes";
import { fakeApi } from "@/test/fakeApi";

function server() {
  fakeApi({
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
  await userEvent.type(screen.getByLabelText("Password"), "secret123");
  await userEvent.click(screen.getByRole("button", { name: /^Sign in/ }));

  await vi.waitFor(() => expect(router.state.location.pathname).toBe("/doctor"), { timeout: 3000 });
  expect(await screen.findByText("Welcome back, Dr. Priya.")).toBeInTheDocument();
  const stored = localStorage.getItem("carevoice.mock-session") ?? "";
  expect(JSON.parse(stored)).toMatchObject({ role: "doctor", name: "Dr. Priya" });
  expect(stored).not.toContain("secret123");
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
  expect(screen.getByText("Ophthalmology · City Eye Hospital")).toBeInTheDocument();

  await userEvent.click(screen.getByRole("button", { name: "Sign out" }));
  expect(router.state.location.pathname).toBe("/login");
  expect(localStorage.getItem("carevoice.mock-session")).toBeNull();
});

test("the demo shortcut signs in as the demo doctor in one click", async () => {
  server();
  const router = open("/login?role=doctor");
  await userEvent.click(await screen.findByRole("button", { name: /Continue as demo doctor/ }));
  expect(router.state.location.pathname).toBe("/doctor");
  expect(await screen.findByText("Signed in as the demo doctor.")).toBeInTheDocument();
});

test("the role switch moves between doctor and patient sign-in", async () => {
  server();
  open("/login");
  await userEvent.click(await screen.findByRole("button", { name: "Patient or carer" }));
  expect(screen.getByLabelText("Mobile number")).toBeInTheDocument();
  expect(screen.getByText(/Got a link from the hospital/)).toBeInTheDocument();
});
