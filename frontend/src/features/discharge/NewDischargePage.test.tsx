import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach } from "vitest";
import { fakeApi } from "@/test/fakeApi";
import { removeRecognition } from "@/test/fakeSpeech";
import { NewDischargePage } from "./NewDischargePage";

const CATARACT = {
  id: "t-cat",
  version: 1,
  name: "Cataract surgery",
  condition: "cataract",
};
const card = (extra: string[]) => ({
  patient_name: "Ramesh",
  age: 68,
  template_id: "t-cat",
  template_name: "Cataract surgery",
  side: "right",
  language: "kn",
  carer_phone: null,
  extra_instructions: extra,
});
let CONSENTED = true; // Ramesh agreed at an earlier discharge
const TIMOLO = "Timolos eye drops 1 drop every week";
const hintsOf = (extras: string[], checked: string[] = []) =>
  extras.includes(TIMOLO) && !checked.includes("Timolos Eye Drops")
    ? {
        "extra_instructions[0]": {
          message:
            '"Timolos Eye Drops" is not a medicine we know. Did you mean Timolol? Fix the name, or confirm it.',
          suggestion: "Timolol",
          misheard: "Timolos",
          medicine_name: "Timolos Eye Drops",
          can_confirm: true,
        },
      }
    : {};
const out = (
  extra: string[],
  unclear: string[],
  status = "draft",
  checked: string[] = [],
) => ({
  hints: hintsOf(extra, checked),
  id: "d-1",
  status,
  card: card(extra),
  unclear_fields: unclear,
  patient: {
    id: "p-1",
    name: "Ramesh",
    age: 68,
    preferred_language: "kn",
    consented: CONSENTED,
  },
  template_version: 1,
  discharged_on: "2026-11-27",
  recovery_day: 1,
  approved_at: status === "sent" ? "2026-11-27T10:00:00Z" : null,
  created_at: "2026-11-27T10:00:00Z",
});

/** Unclear while any extra mentions drops without a dose, like the real server. */
const unclearOf = (extras: string[], checked: string[] = []) =>
  extras.flatMap((e, i) =>
    (/drops/i.test(e) && !/\d/.test(e)) ||
    (e === TIMOLO && !checked.includes("Timolos Eye Drops"))
      ? [`extra_instructions[${i}]`]
      : [],
  );

function renderPage({ dictate = true }: { dictate?: boolean } = {}) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const view = render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <NewDischargePage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  // The page opens on "Snap the summary"; these tests dictate.
  if (dictate) fireEvent.click(screen.getByRole("tab", { name: /Dictate/ }));
  return view;
}

function serverWith(extras: string[]) {
  let current = extras;
  return fakeApi({
    "GET /api/v1/discharges/templates": () => ({ body: [CATARACT] }),
    "POST /api/v1/discharges/extract": (body) => ({
      body: {
        transcript: (body as { transcript: string }).transcript,
        card: card(current),
        unclear_fields: unclearOf(current),
        matched_patient: {
          id: "p-1",
          name: "Ramesh",
          age: 68,
          preferred_language: "kn",
        },
        source: "rules",
        needs_review: false,
      },
    }),
    "POST /api/v1/discharges": (body) => {
      current = (body as { extra_instructions: string[] }).extra_instructions;
      return { status: 201, body: out(current, unclearOf(current)) };
    },
    "PATCH /api/v1/discharges/:id": (body) => {
      current = (body as { extra_instructions: string[] }).extra_instructions;
      const checked =
        (body as { checked_medicines?: string[] }).checked_medicines ?? [];
      return {
        body: out(current, unclearOf(current, checked), "draft", checked),
      };
    },
    "GET /api/v1/delivery/discharges/:id/preview": () => ({
      body: {
        spoken: "Ramesh, ನಿಮ್ಮ ಆರೈಕೆ ಮಾಹಿತಿ.",
        card: {
          language: "kn",
          translated: true,
          partly_translated: false,
          title: "ಕಣ್ಣಿನ ಪೊರೆ ಶಸ್ತ್ರಚಿಕಿತ್ಸೆ",
          greeting: "Ramesh, ನಿಮ್ಮ ಆರೈಕೆ ಮಾಹಿತಿ.",
          red_flags_title: "ಇವುಗಳಲ್ಲಿ ಯಾವುದಾದರೂ ಆದರೆ ಇಂದೇ ಆಸ್ಪತ್ರೆಗೆ ಬನ್ನಿ",
          red_flags: ["ಕಣ್ಣು ಹೆಚ್ಚು ಕೆಂಪಾಗುತ್ತಿದ್ದರೆ"],
          medicines: [],
          dos: [],
          donts: [],
          extras: [
            { text: "Diabetic so check sugar daily", translated: false },
          ],
          follow_up: null,
          labels: {
            medicines: "ಔಷಧಿಗಳು",
            do: "ಮಾಡಿ",
            dont: "ಮಾಡಬೇಡಿ",
            extras: "ವೈದ್ಯರು ಹೇಳಿದ್ದು",
          },
        },
      },
    }),
    "POST /api/v1/discharges/:id/approve": () =>
      unclearOf(current).length
        ? {
            status: 422,
            body: {
              error: {
                code: "unclear_fields",
                message: "Fix",
                details: { unclear_fields: unclearOf(current) },
              },
            },
          }
        : {
            body: { outcome: "approved", discharge: out(current, [], "sent") },
          },
  });
}

afterEach(() => {
  CONSENTED = true;
  vi.unstubAllGlobals();
  removeRecognition();
});

async function dictate(text: string) {
  removeRecognition(); // no mic in tests: the type-instead box is open
  await userEvent.type(await screen.findByRole("textbox"), `${text}{Enter}`);
  await screen.findByText("Discharge card");
}

test("the Ramesh sentence fills the card and can be approved", async () => {
  const calls = serverWith(["Diabetic so check sugar daily"]);
  renderPage();
  await dictate(
    "Ramesh, 68, cataract right eye, standard template, diabetic so check sugar daily, language Kannada.",
  );

  expect(screen.getByLabelText("Patient name")).toHaveValue("Ramesh");
  expect(screen.getByLabelText("Age")).toHaveValue(68);
  expect(screen.getByLabelText("Template")).toHaveValue("t-cat");
  expect(screen.getByLabelText("Side")).toHaveValue("right");
  expect(screen.getByLabelText("Patient's language")).toHaveValue("kn");
  expect(screen.getByLabelText("Instruction 1")).toHaveValue(
    "Diabetic so check sugar daily",
  );

  const approve = screen.getByRole("button", { name: /approve and send/i });
  await waitFor(() => expect(approve).toBeEnabled());
  await userEvent.click(approve);
  expect(await screen.findByText("Discharge approved")).toBeInTheDocument();
  const approveCall = calls.find((c) => c.path.endsWith("/approve"));
  expect(approveCall?.headers.get("Idempotency-Key")).toBeTruthy();
});

test("an unclear dose turns yellow and blocks Approve until fixed", async () => {
  const calls = serverWith(["Add timolol drops"]);
  renderPage();
  await dictate(
    "Ramesh, 68, cataract right eye, language Kannada, add timolol drops",
  );

  const extra = screen.getByLabelText("Instruction 1");
  await waitFor(() => expect(extra.closest("[data-unclear]")).not.toBeNull());
  expect(
    screen.getByText("Say or type the exact dose and how often."),
  ).toBeInTheDocument();
  expect(
    screen.getByRole("button", { name: /approve and send/i }),
  ).toBeDisabled();
  expect(screen.getByRole("status")).toHaveTextContent(
    "1 field needs checking",
  );

  await userEvent.clear(extra);
  await userEvent.type(extra, "Timolol 1 drop twice daily");
  await waitFor(
    () =>
      expect(
        screen.getByLabelText("Instruction 1").closest("[data-unclear]"),
      ).toBeNull(),
    { timeout: 3000 },
  );
  const approve = screen.getByRole("button", { name: /approve and send/i });
  await waitFor(() => expect(approve).toBeEnabled());
  await userEvent.click(approve);
  expect(await screen.findByText("Discharge approved")).toBeInTheDocument();
  expect(calls.filter((c) => c.method === "PATCH").at(-1)?.body).toMatchObject({
    extra_instructions: ["Timolol 1 drop twice daily"],
  });
});

test("a double click on Approve sends one request", async () => {
  const calls = serverWith([]);
  renderPage();
  await dictate("Ramesh, 68, cataract right eye, language Kannada");
  const approve = screen.getByRole("button", { name: /approve and send/i });
  await waitFor(() => expect(approve).toBeEnabled());
  await userEvent.dblClick(approve);
  await screen.findByText("Discharge approved");
  expect(calls.filter((c) => c.path.endsWith("/approve"))).toHaveLength(1);
});

test("the steps show where the doctor is, and the example sentence can be used", async () => {
  const calls = serverWith([]);
  renderPage();
  const steps = screen.getByRole("list", { name: "Discharge steps" });
  expect(within(steps).getByText("Capture").closest("li")).toHaveAttribute(
    "aria-current",
    "step",
  );

  await userEvent.click(
    screen.getByRole("button", { name: /Use the example sentence/ }),
  );
  await screen.findByText("Discharge card");
  const extract = calls.find((c) => c.path.endsWith("/extract"));
  expect((extract?.body as { transcript: string }).transcript).toMatch(
    /^Ramesh, 68, cataract right eye/,
  );
  await screen.findByText(/Ready\. Nothing reaches the patient/);
  expect(within(steps).getByText("Approve").closest("li")).toHaveAttribute(
    "aria-current",
    "step",
  );
});

test("the doctor previews the patient's Kannada card before approving", async () => {
  serverWith(["Diabetic so check sugar daily"]);
  renderPage();
  await dictate(
    "Ramesh, 68, cataract right eye, standard template, diabetic so check sugar daily, language Kannada.",
  );
  const button = await screen.findByRole("button", {
    name: /Preview what the patient gets/,
  });
  await waitFor(() => expect(button).toBeEnabled());
  await userEvent.click(button);
  const preview = await screen.findByRole("region", {
    name: "Patient preview",
  });
  expect(
    within(preview).getByText(/ಕಣ್ಣು ಹೆಚ್ಚು ಕೆಂಪಾಗುತ್ತಿದ್ದರೆ/),
  ).toBeInTheDocument();
  expect(
    within(preview).getByText("Not translated: shown in English"),
  ).toBeInTheDocument();
});

test("a new patient's consent is asked once, then sent with the approval", async () => {
  CONSENTED = false;
  const calls = serverWith([]);
  renderPage();
  await dictate("Ramesh, 68, cataract right eye, language Kannada");
  expect(
    await screen.findByText(/Consent · first time only/),
  ).toBeInTheDocument();
  const approve = screen.getByRole("button", { name: /approve and send/i });
  expect(approve).toBeDisabled();
  await userEvent.click(screen.getByRole("button", { name: "Carer" }));
  expect(approve).toBeDisabled(); // and how they agreed
  await userEvent.click(screen.getByRole("button", { name: "Said yes" }));
  await waitFor(() => expect(approve).toBeEnabled());
  await userEvent.click(approve);
  await screen.findByText("Discharge approved");
  expect(calls.find((c) => c.path.endsWith("/approve"))?.body).toEqual({
    consent_by: "carer",
    consent_method: "spoken",
  });
});

test("a misheard medicine name says what it may be, and one tap fixes it", async () => {
  const calls = serverWith([TIMOLO]);
  renderPage();
  await dictate(
    "Raghav, 70, cataract left eye, Timolos eye drops 1 drop every week, language Kannada",
  );
  expect(await screen.findByText(/Did you mean Timolol\?/)).toBeInTheDocument();
  expect(
    screen.getByRole("button", { name: /approve and send/i }),
  ).toBeDisabled();
  await userEvent.click(screen.getByRole("button", { name: "Use Timolol" }));
  expect(screen.getByLabelText("Instruction 1")).toHaveValue(
    "Timolol eye drops 1 drop every week",
  );
  await waitFor(
    () =>
      expect(
        calls.filter((c) => c.method === "PATCH").at(-1)?.body,
      ).toMatchObject({
        extra_instructions: ["Timolol eye drops 1 drop every week"],
      }),
    { timeout: 3000 },
  );
});

test("a medicine the app does not know can be confirmed by the doctor", async () => {
  const calls = serverWith([TIMOLO]);
  renderPage();
  await dictate(
    "Raghav, 70, cataract left eye, Timolos eye drops 1 drop every week, language Kannada",
  );
  await userEvent.click(
    await screen.findByRole("button", { name: /Timolos Eye Drops is correct/ }),
  );
  await waitFor(
    () =>
      expect(
        calls.filter((c) => c.method === "PATCH").at(-1)?.body,
      ).toMatchObject({
        checked_medicines: ["Timolos Eye Drops"],
      }),
    { timeout: 3000 },
  );
  await waitFor(() =>
    expect(screen.queryByText(/Did you mean Timolol/)).not.toBeInTheDocument(),
  );
});

test("the nurse snaps the sample summary and the card shows what it read", async () => {
  fakeApi({
    "GET /api/v1/discharges/templates": () => ({ body: [CATARACT] }),
    "GET /api/v1/discharges/summary/sample": () => ({
      body: "Name: Ramesh Kumar\nAllergies: Sulfa drugs",
    }),
    "POST /api/v1/discharges/summary": () => ({
      body: {
        transcript: "Name: Ramesh Kumar\nAllergies: Sulfa drugs",
        card: {
          ...card(["Metformin 500 mg twice a day, after food"]),
          language: null,
          source: "summary",
          diagnosis: "Senile cataract, right eye",
          allergies: ["Sulfa drugs"],
          conditions: ["Type 2 diabetes"],
          allergy_checked: false,
        },
        unclear_fields: ["language"],
        hints: {},
        source: "rules",
        needs_review: false,
        read_via: "text",
        notes: [
          "Moxifloxacin: the template already lists Moxifloxacin 0.5% eye drops. Check it matches the summary.",
        ],
      },
    }),
    "POST /api/v1/discharges": () => ({
      status: 201,
      body: out([], ["language"]),
    }),
  });
  renderPage({ dictate: false });

  expect(screen.getByRole("tab", { name: /Snap the summary/ })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  // Photos are taken on this device; there is no "Snap with my phone" hand-off.
  expect(screen.getAllByRole("tab").map((t) => t.textContent?.trim())).toEqual([
    "Snap the summary",
    "Dictate",
  ]);
  await userEvent.click(
    screen.getByRole("button", { name: /Use the sample summary/ }),
  );

  await screen.findByText("Discharge card");
  expect(screen.getByText("Read from the summary's text")).toBeTruthy();
  expect(
    screen.getByText(/the template already lists Moxifloxacin/),
  ).toBeTruthy();
  expect(screen.getByLabelText("Allergies")).toHaveValue("Sulfa drugs");
  expect(screen.getByLabelText("Diagnosis and procedure")).toHaveValue(
    "Senile cataract, right eye",
  );
  expect(screen.getByRole("button", { name: /Start again/ })).toBeTruthy();
});

test("the photographed pages are kept with the draft once it is made", async () => {
  const calls = fakeApi({
    "GET /api/v1/discharges/templates": () => ({ body: [CATARACT] }),
    "POST /api/v1/discharges/summary/pages": () => ({
      body: {
        transcript: "Name: Ramesh Kumar",
        card: { ...card([]), source: "summary" },
        unclear_fields: [],
        hints: {},
        source: "rules",
        needs_review: false,
        read_via: "photo",
        notes: [],
      },
    }),
    "POST /api/v1/discharges": () => ({ status: 201, body: out([], []) }),
    "PUT /api/v1/records/discharges/:id/summary-pages": () => ({
      status: 204,
      body: null,
    }),
  });
  renderPage({ dictate: false });

  await userEvent.upload(
    screen.getByLabelText("Upload the discharge summary"),
    [
      new File(["p1"], "p1.jpg", { type: "image/jpeg" }),
      new File(["p2"], "p2.jpg", { type: "image/jpeg" }),
    ],
  );
  await userEvent.click(
    await screen.findByRole("button", { name: /Done, read all 2 pages/ }),
  );
  await screen.findByText("Discharge card");

  await waitFor(() => expect(calls.some((c) => c.method === "PUT")).toBe(true));
  const order = calls.map((c) => `${c.method} ${c.path}`);
  const put = calls.find((c) => c.method === "PUT")!;
  expect(put.path).toBe("/api/v1/records/discharges/d-1/summary-pages");
  expect(order.indexOf(`PUT ${put.path}`)).toBeGreaterThan(
    order.indexOf("POST /api/v1/discharges"),
  );
  const pages = (
    put.body as { pages: { content_type: string; data: string }[] }
  ).pages;
  expect(pages.map((p) => atob(p.data))).toEqual(["p1", "p2"]);
});

test("removing a line takes its yellow mark with it, and the marks below move up", async () => {
  serverWith([
    "Paracetamol 500 mg twice a day",
    "Add timolol drops",
    "Metformin 500 mg once a day",
  ]);
  renderPage();
  await dictate("Ramesh, 68, cataract right eye, language Kannada");
  const marked = (n: number) =>
    screen.getByLabelText(`Instruction ${n}`).closest("[data-unclear]") !== null;
  await waitFor(() => expect(marked(2)).toBe(true));
  expect(marked(1) || marked(3)).toBe(false);

  // Cancel the first line: timolol is now line 1, and the mark goes with it at once.
  await userEvent.click(screen.getByRole("button", { name: "Remove instruction 1" }));
  expect(screen.getByLabelText("Instruction 1")).toHaveValue("Add timolol drops");
  expect(marked(1)).toBe(true);
  expect(marked(2)).toBe(false); // metformin, which has its dose, is not yellow
  // Still right once the server has seen the change.
  await waitFor(() => expect(marked(1)).toBe(true), { timeout: 3000 });
  await new Promise((r) => setTimeout(r, 900));
  expect(marked(2)).toBe(false);

  // Cancel the yellow line itself: nothing is yellow any more.
  await userEvent.click(screen.getByRole("button", { name: "Remove instruction 1" }));
  expect(screen.getByLabelText("Instruction 1")).toHaveValue("Metformin 500 mg once a day");
  expect(marked(1)).toBe(false);
});
