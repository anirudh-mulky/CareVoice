import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { fakeApi } from "@/test/fakeApi";
import { DoctorProfile } from "./DoctorProfile";

const POST = {
  id: "p-1",
  source: "post",
  at: "2026-12-01T10:00:00Z",
  doctor: "Dr. Priya Raman",
  text: "Your blood report.",
  text_en: "Your blood report.",
  language: "en",
  file: { name: "blood.pdf", content_type: "application/pdf", size_bytes: 20 },
};

function show(canPost: boolean) {
  const api = fakeApi({
    "GET /api/v1/records/discharges/d-1": () => ({
      body: { patient_name: "Ramesh", uhid: null, can_post: canPost, posts: [POST], stays: [] },
    }),
    "POST /api/v1/records/discharges/d-1/posts": () => ({ status: 201, body: POST }),
    "DELETE /api/v1/records/discharges/d-1/posts/:id": () => ({ status: 204, body: null }),
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <DoctorProfile dischargeId="d-1" />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return api;
}

test("a doctor sends a note and removes a post only after a second tap", async () => {
  show(true);
  const send = await screen.findByRole("button", { name: /send to patient/i });
  expect(send).toBeDisabled();
  expect(screen.getByRole("link", { name: /blood\.pdf/ })).toHaveAttribute(
    "href",
    "/api/v1/records/discharges/d-1/posts/p-1/file",
  );
  await userEvent.type(screen.getByLabelText("Note to the patient"), "Come on Monday");
  await userEvent.click(send);
  await waitFor(() => expect(screen.getByLabelText("Note to the patient")).toHaveValue(""));
  await userEvent.click(screen.getByRole("button", { name: "Remove" }));
  expect(screen.getByRole("button", { name: /tap again/i })).toBeInTheDocument();
});

test("someone who is not a doctor can read but not post", async () => {
  show(false);
  expect(await screen.findByText("Your blood report.")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /send to patient/i })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Remove" })).not.toBeInTheDocument();
});

test("the doctor sees the photographed summary pages of this stay", async () => {
  fakeApi({
    "GET /api/v1/records/discharges/d-1": () => ({
      body: {
        patient_name: "Ramesh",
        uhid: null,
        can_post: true,
        posts: [],
        stays: [
          {
            discharge_id: "d-1",
            discharged_on: "2026-12-10",
            name: "Cataract surgery",
            doctor: "Dr. Priya Raman",
            summary_pages: [
              { id: "s-1", n: 1, content_type: "image/jpeg" },
              { id: "s-2", n: 2, content_type: "application/pdf" },
            ],
          },
        ],
      },
    }),
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <DoctorProfile dischargeId="d-1" />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  const first = await screen.findByRole("link", {
    name: "Discharge summary page, 1",
  });
  expect(first).toHaveAttribute(
    "href",
    "/api/v1/records/discharges/d-1/posts/s-1/file",
  );
  expect(first.querySelector("img")).toHaveAttribute(
    "src",
    "/api/v1/records/discharges/d-1/posts/s-1/file",
  );
  // A PDF page shows an icon, not a broken picture.
  expect(
    screen
      .getByRole("link", { name: "Discharge summary page, 2" })
      .querySelector("img"),
  ).toBeNull();
});
