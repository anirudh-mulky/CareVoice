import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  createMemoryRouter,
  MemoryRouter,
  Route,
  RouterProvider,
  Routes,
} from "react-router-dom";
import { afterEach, vi } from "vitest";
import { fakeApi } from "@/test/fakeApi";
import { CapturePage } from "./CapturePage";
import { WaitingForPhone } from "./WaitingForPhone";

vi.mock("qrcode", () => ({
  default: { toDataURL: async () => "data:image/png;base64,AAAA" },
}));

const page = (n: number, extra: Record<string, unknown> = {}) => ({
  id: `p${n}`,
  n,
  kind: "image",
  content_type: "image/jpeg",
  status: "stored",
  size: 400_000,
  error: null,
  has_file: true,
  ...extra,
});
const upload = (
  status: string,
  pages: unknown[],
  extra: Record<string, unknown> = {},
) => ({
  id: "u1",
  status,
  pages,
  record_id: null,
  error: null,
  created_by: "Dr. Priya Raman",
  created_at: "2026-12-12T10:00:00Z",
  capture_url: "/doctor/capture/u1",
  max_pages: 15,
  ...extra,
});

const client = () =>
  new QueryClient({ defaultOptions: { queries: { retry: false } } });

afterEach(() => vi.unstubAllGlobals());

test("the laptop shows a QR for the phone, the pages as they arrive, then opens the record", async () => {
  let pages: unknown[] = [];
  let status = "collecting";
  const calls = fakeApi({
    "POST /api/v1/uploads": () => ({
      status: 201,
      body: upload("collecting", []),
    }),
    "GET /api/v1/uploads/:id": () => ({
      body: upload(
        status,
        pages,
        status === "ready" ? { record_id: "r1" } : {},
      ),
    }),
    "POST /api/v1/uploads/:id/read": () => {
      status = "ready";
      return { status: 202, body: upload("ready", pages, { record_id: "r1" }) };
    },
  });
  pages = [page(1), page(2)];
  const router = createMemoryRouter(
    [
      { path: "/doctor/discharge/new", element: <WaitingForPhone /> },
      { path: "/doctor/case-records/:id", element: <p>record screen</p> },
    ],
    { initialEntries: ["/doctor/discharge/new"] },
  );
  render(
    <QueryClientProvider client={client()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  expect(await screen.findByAltText(/QR code/)).toBeInTheDocument();
  expect(screen.getByText(/\/doctor\/capture\/u1$/)).toBeInTheDocument();
  expect(await screen.findByText("2 pages received")).toBeInTheDocument();
  expect(screen.getByAltText("Page 1")).toHaveAttribute(
    "src",
    "/api/v1/uploads/u1/pages/1?v=p1",
  );

  await userEvent.click(screen.getByRole("button", { name: /Read the pages/ }));
  expect(await screen.findByText("record screen")).toBeInTheDocument();
  expect(router.state.location.pathname).toBe("/doctor/case-records/r1");
  expect(
    calls.filter((c) => c.method === "POST" && c.path === "/api/v1/uploads"),
  ).toHaveLength(1);
});

test("the phone uploads each photo at once, deletes a page and starts reading", async () => {
  let pages: unknown[] = [page(1)];
  let status = "collecting";
  const calls = fakeApi({
    "GET /api/v1/uploads/:id": () => ({ body: upload(status, pages) }),
    "POST /api/v1/uploads/:id/pages": () => {
      pages = [...pages, page(pages.length + 1)];
      return { status: 201, body: { n: pages.length } };
    },
    "DELETE /api/v1/uploads/:id/pages/:n": () => {
      pages = pages.slice(0, -1);
      return { body: upload("collecting", pages) };
    },
    "POST /api/v1/uploads/:id/read": () => {
      status = "reading";
      return { status: 202, body: upload("reading", pages) };
    },
  });
  render(
    <QueryClientProvider client={client()}>
      <MemoryRouter initialEntries={["/doctor/capture/u1"]}>
        <Routes>
          <Route path="/doctor/capture/:uploadId" element={<CapturePage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  expect(await screen.findByText("1 of 15 pages")).toBeInTheDocument();
  // jsdom cannot decode images, so the photo goes as chosen (a real phone re-encodes it).
  const photo = new File(['"jpeg"'], "page.jpg", { type: "image/jpeg" });
  await userEvent.upload(
    screen.getByLabelText("Take a photo of a page"),
    photo,
  );
  await waitFor(() =>
    expect(screen.getByText("2 of 15 pages")).toBeInTheDocument(),
  );
  const sent = calls.find(
    (c) => c.method === "POST" && c.path === "/api/v1/uploads/u1/pages",
  );
  expect(sent?.headers.get("content-type")).toBe("image/jpeg");

  await userEvent.click(screen.getByRole("button", { name: "Delete page 2" }));
  await waitFor(() =>
    expect(screen.getByText("1 of 15 pages")).toBeInTheDocument(),
  );

  await userEvent.click(screen.getByRole("button", { name: /Read the pages/ }));
  expect(await screen.findByText(/Reading page by page/)).toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: /Retake/ }),
  ).not.toBeInTheDocument();
});
