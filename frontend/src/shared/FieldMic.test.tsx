import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render as rtlRender, screen } from "@testing-library/react";
import type { ReactElement } from "react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, vi } from "vitest";
import { DischargeCardForm } from "@/features/discharge/DischargeCardForm";
import type { DischargeCard } from "@/shared/api/client";
import { installRecognition, removeRecognition } from "@/test/fakeSpeech";
import { toEmail } from "./dictation";

/** The card form asks the server for wards and consultants; here there is no server. */
const render = (ui: ReactElement) =>
  rtlRender(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      {ui}
    </QueryClientProvider>,
  );
import { WithMic } from "./FieldMic";

afterEach(() => removeRecognition());

/** Tap the mic, "speak" (the fake recogniser's script), tap again to stop. */
async function speak(button: HTMLElement) {
  await userEvent.click(button);
  await userEvent.click(button);
}

function NameField() {
  const [name, setName] = useState("");
  return (
    <WithMic label="Speak the name" onValue={setName}>
      <input
        aria-label="Name"
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
    </WithMic>
  );
}

function EmailField() {
  const [email, setEmail] = useState("old@hospital.in");
  return (
    <WithMic
      label="Speak the email"
      parse={toEmail}
      hint="Say it like priya at hospital dot in."
      onValue={setEmail}
    >
      <input
        aria-label="Email"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
      />
    </WithMic>
  );
}

test("speaking into a field fills it, without the recogniser's full stop", async () => {
  installRecognition([{ kind: "result", text: "Ramesh Kumar." }]);
  render(<NameField />);

  await speak(screen.getByRole("button", { name: "Speak the name" }));

  expect(screen.getByLabelText("Name")).toHaveValue("Ramesh Kumar");
});

test("speech that does not fit the field leaves it alone and says how to say it", async () => {
  installRecognition([{ kind: "result", text: "my email is the usual one" }]);
  render(<EmailField />);

  await speak(screen.getByRole("button", { name: "Speak the email" }));

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Say it like priya at hospital dot in.",
  );
  expect(screen.getByLabelText("Email")).toHaveValue("old@hospital.in");
});

test("in a browser without speech recognition the mic says so and typing still works", async () => {
  render(<NameField />);

  await userEvent.click(screen.getByRole("button", { name: "Speak the name" }));

  expect(await screen.findByRole("alert")).toHaveTextContent(/type instead/i);
  await userEvent.type(screen.getByLabelText("Name"), "Sunita");
  expect(screen.getByLabelText("Name")).toHaveValue("Sunita");
});

test("a spelled-out email is written as an address", async () => {
  installRecognition([{ kind: "result", text: "Priya at hospital dot in" }]);
  render(<EmailField />);

  await speak(screen.getByRole("button", { name: "Speak the email" }));

  expect(screen.getByLabelText("Email")).toHaveValue("priya@hospital.in");
});

const CARD: DischargeCard = {
  source: "dictation",
  allergy_checked: false,
  patient_name: "Ramesh",
  age: 68,
  template_id: "t-cat",
  template_name: "Cataract surgery",
  side: "right",
  language: "kn",
  carer_phone: null,
  extra_instructions: [],
};
const TEMPLATES = [
  {
    id: "t-cat",
    version: 1,
    name: "Cataract surgery",
    condition: "cataract",
    unchecked_languages: [],
  },
  {
    id: "t-cs",
    version: 1,
    name: "C-section",
    condition: "c-section",
    unchecked_languages: [],
  },
];

test("the discharge card's dropdowns and numbers can be spoken", async () => {
  const onChange = vi.fn();
  installRecognition([{ kind: "result", text: "Tamil" }]);
  render(
    <DischargeCardForm
      card={CARD}
      unclear={[]}
      templates={TEMPLATES}
      onChange={onChange}
    />,
  );

  await speak(
    screen.getByRole("button", { name: "Say the patient's language" }),
  );
  expect(onChange).toHaveBeenLastCalledWith(
    expect.objectContaining({ language: "ta" }),
  );

  installRecognition([{ kind: "result", text: "both eyes" }]);
  await speak(screen.getByRole("button", { name: "Say the side" }));
  expect(onChange).toHaveBeenLastCalledWith(
    expect.objectContaining({ side: "both" }),
  );

  installRecognition([{ kind: "result", text: "c section" }]);
  await speak(screen.getByRole("button", { name: "Say the template" }));
  expect(onChange).toHaveBeenLastCalledWith(
    expect.objectContaining({
      template_id: "t-cs",
      template_name: "C-section",
    }),
  );

  installRecognition([{ kind: "result", text: "seventy two" }]);
  await speak(screen.getByRole("button", { name: "Speak the age" }));
  expect(onChange).toHaveBeenLastCalledWith(
    expect.objectContaining({ age: 72 }),
  );

  installRecognition([
    {
      kind: "result",
      text: "nine eight four five zero one two three four five",
    },
  ]);
  await speak(
    screen.getByRole("button", { name: "Speak the carer's phone number" }),
  );
  expect(onChange).toHaveBeenLastCalledWith(
    expect.objectContaining({ carer_phone: "+91 98450 12345" }),
  );
});

test("naming two sides at once is not guessed", async () => {
  const onChange = vi.fn();
  installRecognition([{ kind: "result", text: "left and right" }]);
  render(
    <DischargeCardForm
      card={CARD}
      unclear={[]}
      templates={TEMPLATES}
      onChange={onChange}
    />,
  );

  await speak(screen.getByRole("button", { name: "Say the side" }));

  expect(onChange).not.toHaveBeenCalled();
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Say right, left, both, or not applicable.",
  );
});
