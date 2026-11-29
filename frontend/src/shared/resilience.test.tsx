/** After an update, and on a phone over plain http, the app explains itself instead of failing. */
import { render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { afterEach, vi } from "vitest";
import { installRecognition, removeRecognition } from "@/test/fakeSpeech";
import { page } from "./lazyRoute";
import { RouteError } from "./RouteError";
import { VoiceInput } from "./VoiceInput";

const reload = vi.fn();

afterEach(() => {
  sessionStorage.clear();
  reload.mockClear();
  vi.unstubAllGlobals();
  removeRecognition();
});

function stubReload() {
  vi.stubGlobal("location", { ...window.location, reload });
}

test("a screen file missing after an update reloads the app once", async () => {
  stubReload();
  const failing = page(() => Promise.reject(new Error("Failed to fetch dynamically imported module")), () => () => null);
  void failing(); // reloading: never settles
  await Promise.resolve();
  expect(reload).toHaveBeenCalledTimes(1);

  // A second failure right after (a real outage) shows the error instead of looping.
  await expect(failing()).rejects.toThrow(/dynamically imported/);
  expect(reload).toHaveBeenCalledTimes(1);
});

test("the error screen speaks every language and offers a reload", async () => {
  const router = createMemoryRouter(
    [{ path: "/", element: <p>ok</p>, loader: () => { throw new Error("boom"); }, errorElement: <RouteError /> }],
    { initialEntries: ["/"] },
  );
  render(<RouterProvider router={router} />);
  const alert = await screen.findByRole("alert");
  expect(alert).toHaveTextContent("Something went wrong on this screen");
  expect(alert).toHaveTextContent("ಏನೋ"); // Kannada line present
  expect(screen.getByRole("button", { name: /Try again/ })).toBeInTheDocument();
});

test("on a plain-http address the mic is off, the reason is shown and typing is open", () => {
  installRecognition([]);
  vi.stubGlobal("isSecureContext", false);
  render(<VoiceInput lang="en" onText={() => {}} />);
  expect(screen.getByRole("alert")).toHaveTextContent("The microphone does not work on this link");
  expect(screen.getByRole("button", { name: "Tap and speak" })).toBeDisabled();
  expect(screen.getByRole("textbox")).toBeInTheDocument();
});
