import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, vi } from "vitest";
import { fakeApi } from "@/test/fakeApi";
import { PushToggle } from "./PushToggle";

const SUB = { endpoint: "https://push.example.org/send/phone-1", keys: { p256dh: "BPfake-public-key", auth: "fake-auth" } };

/** A browser that can do push: Notification, PushManager and a ready service worker. */
function browserWithPush(permission: NotificationPermission, answer: NotificationPermission = "granted") {
  const subscribe = vi.fn(async () => ({ toJSON: () => SUB }));
  const pushManager = { getSubscription: vi.fn(async () => null), subscribe };
  const registration = { pushManager, active: { postMessage: vi.fn() } };
  const notification = Object.assign(function Notification() {}, {
    permission,
    requestPermission: vi.fn(async () => {
      notification.permission = answer;
      return answer;
    }),
  });
  vi.stubGlobal("Notification", notification);
  vi.stubGlobal("PushManager", function PushManager() {});
  Object.defineProperty(navigator, "serviceWorker", {
    configurable: true,
    value: { ready: Promise.resolve(registration), getRegistration: vi.fn(async () => registration) },
  });
  return { subscribe, notification };
}

function show(publicKey: string | null) {
  const calls = fakeApi({
    "GET /api/v1/patient/good/push": () => ({ body: { public_key: publicKey } }),
    "POST /api/v1/patient/good/push": () => ({ status: 204, body: null }),
  });
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <PushToggle token="good" lang="kn" />
    </QueryClientProvider>,
  );
  return calls;
}

afterEach(() => {
  vi.unstubAllGlobals();
  Reflect.deleteProperty(navigator, "serviceWorker");
});

test("the patient turns on reminders in Kannada and the phone is saved", async () => {
  const { subscribe } = browserWithPush("default");
  const calls = show("BPublicKeyForTests");
  await userEvent.click(await screen.findByRole("button", { name: "ಜ್ಞಾಪನೆಗಳನ್ನು ಆನ್ ಮಾಡಿ" }));
  expect(await screen.findByText("ಈ ಫೋನ್‌ಗೆ ಜ್ಞಾಪನೆಗಳು ಆನ್ ಆಗಿವೆ")).toBeInTheDocument();
  expect(subscribe).toHaveBeenCalledWith(expect.objectContaining({ userVisibleOnly: true }));
  expect(calls.find((c) => c.method === "POST")?.body).toEqual(SUB);
});

test("saying no to notifications saves nothing", async () => {
  browserWithPush("default", "denied");
  const calls = show("BPublicKeyForTests");
  await userEvent.click(await screen.findByRole("button", { name: "ಜ್ಞಾಪನೆಗಳನ್ನು ಆನ್ ಮಾಡಿ" }));
  expect(await screen.findByText(/ಜ್ಞಾಪನೆಗಳನ್ನು ತಡೆಯಲಾಗಿದೆ/)).toBeInTheDocument();
  expect(calls.some((c) => c.method === "POST")).toBe(false);
});

test("the button is hidden when the server has web push off", async () => {
  browserWithPush("default");
  const calls = show(null);
  await waitFor(() => expect(calls.some((c) => c.path === "/api/v1/patient/good/push")).toBe(true));
  expect(screen.queryByRole("button")).not.toBeInTheDocument();
});

test("every language has the reminder strings", async () => {
  for (const lang of ["en", "kn", "hi", "ta"]) {
    const strings = (await import(`@/i18n/${lang}.json`)).default as Record<string, string>;
    for (const key of ["patient.push_turn_on", "patient.push_on", "patient.push_blocked", "patient.push_failed"]) {
      expect(strings[key], `${lang} ${key}`).toBeTruthy();
    }
  }
});
