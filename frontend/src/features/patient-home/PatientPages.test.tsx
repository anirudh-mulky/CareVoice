import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { afterEach } from "vitest";
import { routes } from "@/app/routes";
import { fakeApi } from "@/test/fakeApi";
import { installSynthesis, removeSynthesis, voice } from "@/test/fakeSpeech";

const CARD = {
  language: "kn",
  translated: true,
  title: "ಕಣ್ಣಿನ ಪೊರೆ ಶಸ್ತ್ರಚಿಕಿತ್ಸೆ",
  greeting: "Ramesh, ನಿಮ್ಮ ಕಣ್ಣಿನ ಪೊರೆ ಶಸ್ತ್ರಚಿಕಿತ್ಸೆ ನಂತರದ ಆರೈಕೆ ಮಾಹಿತಿ ಇಲ್ಲಿದೆ.",
  red_flags_title: "ಇವುಗಳಲ್ಲಿ ಯಾವುದಾದರೂ ಆದರೆ ಇಂದೇ ಆಸ್ಪತ್ರೆಗೆ ಬನ್ನಿ",
  red_flags: ["ದೃಷ್ಟಿ ಇದ್ದಕ್ಕಿದ್ದಂತೆ ಕಡಿಮೆಯಾದರೆ ಅಥವಾ ಕಾಣಿಸದಿದ್ದರೆ", "ಕಣ್ಣು ಹೆಚ್ಚು ಕೆಂಪಾಗುತ್ತಿದ್ದರೆ"],
  medicines: [{ name: "Moxifloxacin 0.5% eye drops", instructions: "ದಿನಕ್ಕೆ 4 ಬಾರಿ, 1 ಹನಿ, 7 ದಿನ" }],
  dos: ["ಹೊರಗೆ ಹೋಗುವಾಗ ಕಪ್ಪು ಕನ್ನಡಕ ಧರಿಸಿ"],
  donts: ["ಆಪರೇಷನ್ ಆದ ಕಣ್ಣನ್ನು ಉಜ್ಜಬೇಡಿ ಅಥವಾ ಒತ್ತಬೇಡಿ"],
  extras: [{ text: "Diabetic so check sugar daily", translated: false }],
  follow_up: "7ನೇ ದಿನ ತಪಾಸಣೆಗೆ ಬನ್ನಿ",
  labels: { medicines: "ನಿಮ್ಮ ಔಷಧಿಗಳು", do: "ಹೀಗೆ ಮಾಡಿ", dont: "ಹೀಗೆ ಮಾಡಬೇಡಿ", extras: "ನಿಮ್ಮ ವೈದ್ಯರು ಇದನ್ನೂ ಹೇಳಿದ್ದಾರೆ" },
};
const home = (viewer: { type: string; name: string }, card = CARD, demoNumber = false) => ({
  patient_name: "Ramesh",
  viewer,
  language: card.language,
  hospital: { name: "CareVoice Demo Hospital", phone: "+91 90000 00000", demo_number: demoNumber },
  status: "sent",
  recovery_day: 3,
  card,
});
const NOTE = {
  id: "m-1",
  direction: "to_patient",
  kind: "instructions",
  text: "Ramesh, ನಿಮ್ಮ ಆರೈಕೆ ಮಾಹಿತಿ. ಇವುಗಳಲ್ಲಿ ಯಾವುದಾದರೂ ಆದರೆ ಇಂದೇ ಆಸ್ಪತ್ರೆಗೆ ಬನ್ನಿ.",
  text_en: "Ramesh, your care card.",
  language: "kn",
  audio_url: null,
  played_at: null,
  created_at: "2026-11-27T10:00:00Z",
};

function server(viewer = { type: "patient", name: "Ramesh" }, card = CARD, demoNumber = false) {
  return fakeApi({
    "GET /api/v1/patient/good": () => ({ body: home(viewer, card, demoNumber) }),
    "GET /api/v1/patient/good/messages": () => ({ body: [NOTE] }),
    "POST /api/v1/patient/good/messages/:id/played": () => ({ status: 204, body: null }),
    "GET /api/v1/patient/bad": () => ({
      status: 404,
      body: { error: { code: "link_invalid", message: "This link is not valid any more." } },
    }),
    "GET /api/v1/patient/closed": () => ({
      status: 410,
      body: {
        error: {
          code: "care_closed",
          message: "Your care at home has finished.",
          details: { hospital_phone: "+91 90000 00000", hospital_name: "CareVoice Demo Hospital", language: "kn" },
        },
      },
    }),
  });
}

function open(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <RouterProvider router={createMemoryRouter(routes, { initialEntries: [path] })} />
    </QueryClientProvider>,
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
  removeSynthesis();
});

test("the patient link shows the Kannada card with red flags first", async () => {
  server();
  open("/p/good");
  const redFlags = await screen.findByRole("heading", { name: CARD.red_flags_title });
  const headings = screen.getAllByRole("heading").map((h) => h.textContent);
  expect(headings.indexOf(CARD.red_flags_title)).toBeLessThan(headings.indexOf("ನಿಮ್ಮ ಔಷಧಿಗಳು"));
  expect(within(redFlags.closest("section")!).getByText(CARD.red_flags[0]!)).toBeInTheDocument();
  expect(screen.getByText("ಚೇತರಿಕೆಯ 3ನೇ ದಿನ")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: /ಆಸ್ಪತ್ರೆಗೆ ಕರೆ ಮಾಡಿ/ })).toHaveAttribute("href", "tel:+919000000000");
  expect(screen.getByText("ಇಂಗ್ಲಿಷ್‌ನಲ್ಲಿ (ಇನ್ನೂ ಅನುವಾದವಾಗಿಲ್ಲ)")).toBeInTheDocument();
  expect(screen.getByText(/ಈ ಆ್ಯಪ್ ನಿಮ್ಮ ವೈದ್ಯರಿಗೆ ಬದಲಿಯಲ್ಲ/)).toBeInTheDocument();
});

test("the care card plays aloud in Kannada and the play is recorded", async () => {
  const spoken = installSynthesis([voice("kn-IN")]);
  const calls = server();
  open("/p/good");
  await screen.findByText("ನಿಮ್ಮ ಆರೈಕೆ ಮಾಹಿತಿ ಕೇಳಿ");
  const player = screen.getByText("ನಿಮ್ಮ ಆರೈಕೆ ಮಾಹಿತಿ ಕೇಳಿ").parentElement!;
  await userEvent.click(within(player).getByRole("button", { name: "ಕೇಳಿ" }));
  await waitFor(() => expect(spoken.length).toBeGreaterThan(0));
  expect(spoken.every((s) => s.lang === "kn-IN")).toBe(true);
  await waitFor(() => expect(calls.some((c) => c.path.endsWith("/m-1/played"))).toBe(true));
});

test("the carer's link shows the same card, marked as the carer view", async () => {
  server({ type: "carer", name: "Kiran" });
  open("/p/good");
  expect(await screen.findByText("ಆರೈಕೆದಾರರ ನೋಟ: Ramesh ಅವರ ಆರೈಕೆ ಮಾಹಿತಿ")).toBeInTheDocument();
  expect(screen.getByRole("heading", { name: CARD.red_flags_title })).toBeInTheDocument();
});

test("an expired link explains what to do", async () => {
  server();
  open("/p/bad");
  expect(await screen.findByRole("alert")).toHaveTextContent("Please call the hospital");
});

test("the chat shows the care team's voice note", async () => {
  server();
  open("/p/good/chat");
  expect(await screen.findByText(NOTE.text)).toBeInTheDocument();
  expect(screen.getByText("ನಿಮ್ಮ ಆರೈಕೆ ತಂಡ")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "ಕೇಳಿ" })).toBeInTheDocument();
});

test("an untranslated card says it is shown in English", async () => {
  server({ type: "patient", name: "Kavya" }, { ...CARD, language: "en", translated: false });
  open("/p/good");
  expect(await screen.findByRole("note")).toHaveTextContent("Not yet translated into your language");
});

test("My records shows the doctor, what they sent and past stays", async () => {
  fakeApi({
    "GET /api/v1/patient/good": () => ({ body: home({ type: "patient", name: "Ramesh" }) }),
    "GET /api/v1/patient/good/messages": () => ({ body: [] }),
    "GET /api/v1/patient/good/records": () => ({
      body: {
        patient_name: "Ramesh",
        uhid: "CV-1",
        doctors: [{ name: "Dr. Priya Raman", specialty: "Ophthalmology", current: true }],
        updates: [
          {
            id: "p-1",
            source: "post",
            at: "2026-12-01T10:00:00Z",
            doctor: "Dr. Priya Raman",
            text: "Your blood report.",
            text_en: "Your blood report.",
            language: "en",
            file: { name: "blood.pdf", content_type: "application/pdf", size_bytes: 20 },
          },
        ],
        stays: [{ discharge_id: "d-1", discharged_on: "2026-11-27", name: "Cataract", doctor: "Dr. Priya Raman", medicines: [] }],
      },
    }),
  });
  open("/p/good/records");
  expect(await screen.findByText("Your blood report.")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: /blood\.pdf/ })).toHaveAttribute("href", "/api/v1/patient/good/records/files/p-1");
  expect(screen.getByText("Cataract")).toBeInTheDocument();
});

test("the bottom bar has the care card, a big Speak button and messages", async () => {
  server();
  open("/p/good");
  const nav = await screen.findByRole("navigation", { name: "ಆರೈಕೆ ಮಾಹಿತಿ" });
  const links = within(nav).getAllByRole("link");
  expect(links.map((a) => a.getAttribute("href"))).toEqual(["/p/good", "/p/good/report", "/p/good/chat", "/p/good/records"]);
  expect(within(nav).getByRole("link", { name: "ಮಾತನಾಡಿ" })).toBeInTheDocument();
});

test("play buttons are labelled in the screen's language even when the audio is in another", async () => {
  // An English screen whose care-card voice note was sent in Kannada.
  fakeApi({
    "GET /api/v1/patient/good": () => ({
      body: { ...home({ type: "patient", name: "Ramesh" }), ui_language: "en", language: "en" },
    }),
    "GET /api/v1/patient/good/messages": () => ({ body: [NOTE] }),
  });
  open("/p/good");
  await screen.findByText("Listen to your care card");
  const player = screen.getByText("Listen to your care card").parentElement!;
  expect(within(player).getByRole("button", { name: "Play" })).toBeInTheDocument();
});

test("a card with lines added since translation says some lines are in English", async () => {
  server({ type: "patient", name: "Ramesh" }, { ...CARD, translated: true, partly_translated: true } as typeof CARD);
  open("/p/good");
  expect(await screen.findByRole("note")).toHaveTextContent("ಕೆಲವು ಸಾಲುಗಳು ಇತ್ತೀಚೆಗೆ ಬದಲಾಗಿವೆ");
});

test("a card translated automatically carries its note in the patient's language", async () => {
  const note = "ಈ ಕಾರ್ಡ್ ಅನ್ನು ಸ್ವಯಂಚಾಲಿತವಾಗಿ ಅನುವಾದಿಸಲಾಗಿದೆ.";
  server({ type: "patient", name: "Ramesh" }, { ...CARD, machine_note: note } as typeof CARD);
  open("/p/good");
  expect(await screen.findByRole("note")).toHaveTextContent(note);
});

test("a checked card has no automatic-translation note", async () => {
  server({ type: "patient", name: "Ramesh" }, CARD);
  open("/p/good");
  await screen.findByRole("heading", { name: "Ramesh" });
  expect(screen.queryByRole("note")).toBeNull();
});

test("a closed care episode shows a calm screen in the patient's language with the hospital's number", async () => {
  server();
  open("/p/closed");
  expect(await screen.findByText("ಮನೆಯಲ್ಲಿನ ನಿಮ್ಮ ಆರೈಕೆ ಮುಗಿದಿದೆ. ನಿಮಗೆ ಚಿಂತೆ ಇದ್ದರೆ, ಆಸ್ಪತ್ರೆಗೆ ಕರೆ ಮಾಡಿ.")).toBeInTheDocument();
  const call = screen.getAllByRole("link").find((a) => a.getAttribute("href") === "tel:+919000000000");
  expect(call).toBeDefined();
  // No "speak now" or care card: nothing to report into.
  expect(screen.queryByRole("navigation")).not.toBeInTheDocument();
});

test("on the demo the hospital number is labelled as a demo number, in the patient's language", async () => {
  server(undefined, CARD, true);
  open("/p/good");
  expect(await screen.findByText("ಡೆಮೊ ಸಂಖ್ಯೆ: +91 90000 00000")).toBeInTheDocument();
});

test("a real hospital number carries no demo label", async () => {
  server();
  open("/p/good");
  await screen.findByRole("heading", { name: CARD.red_flags_title });
  expect(screen.queryByText(/ಡೆಮೊ ಸಂಖ್ಯೆ/)).not.toBeInTheDocument();
});

test("every part of the care card can be heard", async () => {
  server();
  open("/p/good");
  await screen.findByRole("heading", { name: CARD.red_flags_title });
  for (const title of [CARD.red_flags_title, ...Object.values(CARD.labels)]) {
    const section = screen.getByRole("heading", { name: title }).closest("section")!;
    expect(within(section).getAllByRole("button", { name: "ಕೇಳಿ" }).length, title).toBeGreaterThan(0);
  }
  const followUp = screen.getByText(CARD.follow_up).closest("div")!;
  expect(within(followUp).getByRole("button", { name: "ಕೇಳಿ" })).toBeInTheDocument();
  // The "check you understood" card too.
  const teachback = screen.getByRole("heading", { name: "ಎಚ್ಚರಿಕೆಯ ಲಕ್ಷಣಗಳು ನಿಮಗೆ ಗೊತ್ತೇ?" }).closest("section")!;
  expect(within(teachback).getByRole("button", { name: "ಕೇಳಿ" })).toBeInTheDocument();
});

test("the medicines are read in Kannada; an extra line not translated yet in an English voice", async () => {
  const spoken = installSynthesis([voice("kn-IN"), voice("en-IN")]);
  server();
  open("/p/good");
  const medicines = (await screen.findByRole("heading", { name: CARD.labels.medicines })).closest("section")!;
  await userEvent.click(within(medicines).getByRole("button", { name: "ಕೇಳಿ" }));
  await waitFor(() => expect(spoken.some((s) => s.text.includes("Moxifloxacin"))).toBe(true));
  expect(spoken.filter((s) => s.text.includes("Moxifloxacin")).every((s) => s.lang === "kn-IN")).toBe(true);

  const extras = screen.getByRole("heading", { name: CARD.labels.extras }).closest("section")!;
  await userEvent.click(within(extras).getByRole("button", { name: "ಕೇಳಿ" }));
  await waitFor(() => expect(spoken.some((s) => s.text.includes("Diabetic"))).toBe(true));
  expect(spoken.filter((s) => s.text.includes("Diabetic")).every((s) => s.lang.startsWith("en"))).toBe(true);
});
