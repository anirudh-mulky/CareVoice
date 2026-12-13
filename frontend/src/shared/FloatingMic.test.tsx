import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, vi } from "vitest";
import { FakeRecognition, installRecognition, removeRecognition } from "@/test/fakeSpeech";
import { FloatingMic } from "./FloatingMic";

afterEach(() => {
  removeRecognition();
  localStorage.clear();
});

test("one tap keeps it listening: every sentence goes to the page until tapped again", async () => {
  const onText = vi.fn();
  installRecognition([{ kind: "result", text: "age 70" }]);
  render(<FloatingMic label="Speak a change" onText={onText} />);
  const mic = screen.getByRole("button", { name: "Speak a change" });
  expect(mic).toHaveAttribute("aria-pressed", "false");

  await userEvent.click(mic);
  expect(mic).toHaveAttribute("aria-pressed", "true");
  expect(FakeRecognition.instances).toHaveLength(1);

  // The browser ends the sentence by itself: it is sent, and listening starts again.
  await act(async () => FakeRecognition.instances[0]!.stop());
  expect(onText).toHaveBeenCalledWith("age 70");
  await vi.waitFor(() => expect(FakeRecognition.instances).toHaveLength(2));
  expect(FakeRecognition.instances[1]!.started).toBe(true);

  // Tap to stop: what was said so far still goes through, and it does not start again.
  await userEvent.click(mic);
  expect(onText).toHaveBeenCalledTimes(2);
  expect(mic).toHaveAttribute("aria-pressed", "false");
  expect(FakeRecognition.instances).toHaveLength(2);
});

test("the page's answer shows in its bubble, with an action", async () => {
  const undo = vi.fn();
  render(
    <FloatingMic
      label="Speak a change"
      onText={() => {}}
      note={{ tone: "ok", text: "Age: 70", action: { label: "Undo", run: undo } }}
    />,
  );
  expect(screen.getByRole("status")).toHaveTextContent("Age: 70");
  await userEvent.click(screen.getByRole("button", { name: "Undo" }));
  expect(undo).toHaveBeenCalled();
});

test("it can be dragged; a drag is not a tap, and the spot is remembered", async () => {
  render(<FloatingMic label="Speak a change" onText={() => {}} />);
  const mic = screen.getByRole("button", { name: "Speak a change" });
  const box = mic.parentElement!;
  const start = { right: parseFloat(box.style.right), bottom: parseFloat(box.style.bottom) };
  const user = userEvent.setup();
  await user.pointer([
    { keys: "[MouseLeft>]", target: mic, coords: { clientX: 500, clientY: 500 } },
    { target: mic, coords: { clientX: 440, clientY: 400 } },
    { keys: "[/MouseLeft]", target: mic, coords: { clientX: 440, clientY: 400 } },
  ]);
  expect(parseFloat(box.style.right)).toBe(start.right + 60);
  expect(parseFloat(box.style.bottom)).toBe(start.bottom + 100);
  expect(mic).toHaveAttribute("aria-pressed", "false");
  expect(JSON.parse(localStorage.getItem("carevoice.floating-mic")!)).toEqual({
    right: start.right + 60,
    bottom: start.bottom + 100,
  });
});
