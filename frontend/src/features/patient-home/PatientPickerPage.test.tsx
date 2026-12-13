import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { afterEach, vi } from "vitest";
import { routes } from "@/app/routes";
import { tokenFromLink } from "./patientLink";

function renderAt(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

function serve(demo: boolean) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.includes("/auth/options")) return Response.json({ demo_login: demo, signup: false });
    if (url.includes("/delivery/demo-links")) {
      return demo
        ? Response.json([
            {
              patient_name: "Ramesh Kumar",
              template_name: "Cataract surgery",
              language: "kn",
              links: [{ recipient_type: "patient", name: "Ramesh Kumar", relation: null, url: "/p/demo-token-123" }],
            },
          ])
        : Response.json({ detail: "Not Found" }, { status: 404 });
    }
    return Response.json({});
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

afterEach(() => vi.unstubAllGlobals());

test("on a real deploy the patient page explains the link and never asks for demo patients", async () => {
  const fetchMock = serve(false);
  renderAt("/patient");
  expect(await screen.findByRole("heading", { name: "Open your care card" })).toBeInTheDocument();
  expect(screen.queryByText(/Could not load demo patients/)).not.toBeInTheDocument();
  expect(fetchMock.mock.calls.some(([u]) => String(u instanceof Request ? u.url : u).includes("demo-links"))).toBe(false);
});

test("a pasted patient link opens that patient's card", async () => {
  serve(false);
  const router = renderAt("/patient");
  await userEvent.type(
    await screen.findByLabelText(/Paste it here/),
    "https://carevoice.example/p/OAsOJUFFZvkQ-lTFoK1Yow",
  );
  await userEvent.click(screen.getByRole("button", { name: /Open/ }));
  await waitFor(() => expect(router.state.location.pathname).toBe("/p/OAsOJUFFZvkQ-lTFoK1Yow"));
});

test("text that is not a link gets a plain explanation", async () => {
  serve(false);
  renderAt("/patient");
  await userEvent.type(await screen.findByLabelText(/Paste it here/), "hello");
  await userEvent.click(screen.getByRole("button", { name: /Open/ }));
  expect(screen.getByRole("alert")).toHaveTextContent(/doesn't look like a CareVoice link/);
});

test("on the demo a patient signs in with phone and code and lands on their own link", async () => {
  const calls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const request = input instanceof Request ? input : new Request(String(input));
      const url = request.url;
      calls.push(url);
      if (url.includes("/auth/options")) return Response.json({ demo_login: true, signup: false });
      if (url.endsWith("/patient-login/code")) return Response.json({ sent: true, demo: true });
      if (url.endsWith("/patient-login/verify")) {
        const body = (await request.json()) as { code: string };
        return body.code === "123456"
          ? Response.json([
              { recipient_type: "patient", name: "Murugan Selvam", patient_name: "Murugan Selvam", relation: null, url: "/p/mine-123" },
            ])
          : Response.json({ error: { code: "wrong_code", message: "That code is not right." } }, { status: 401 });
      }
      return Response.json({});
    }),
  );
  const router = renderAt("/patient");
  await userEvent.type(await screen.findByLabelText(/Mobile number/), "9000010003");
  await userEvent.click(screen.getByRole("button", { name: /Get code/ }));
  await userEvent.type(await screen.findByLabelText(/One-time code/), "000000");
  await userEvent.click(screen.getByRole("button", { name: /Sign in/ }));
  expect(await screen.findByRole("alert")).toHaveTextContent("That code is not right.");
  await userEvent.clear(screen.getByLabelText(/One-time code/));
  await userEvent.type(screen.getByLabelText(/One-time code/), "123456");
  await userEvent.click(screen.getByRole("button", { name: /Sign in/ }));
  await waitFor(() => expect(router.state.location.pathname).toBe("/p/mine-123"));
  expect(calls.some((u) => u.includes("demo-links"))).toBe(false);
});

test("tokens come out of full links, short paths and bare tokens", () => {
  expect(tokenFromLink(" https://x.example/p/AbCdEfGhIjK_-1?x=1 ")).toBe("AbCdEfGhIjK_-1");
  expect(tokenFromLink("/p/AbCdEfGhIjK")).toBe("AbCdEfGhIjK");
  expect(tokenFromLink("AbCdEfGhIjK")).toBe("AbCdEfGhIjK");
  expect(tokenFromLink("short")).toBeNull();
  expect(tokenFromLink("https://x.example/doctor")).toBeNull();
});
