import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, vi } from "vitest";
import { fakeApi } from "@/test/fakeApi";
import { AlertToggle } from "./AlertToggle";

const SUB = {
  endpoint: "https://push.example.org/send/doctor-a",
  keys: { p256dh: "BPfake-doctor-key", auth: "fake-auth" },
};

function browserWithPush() {
  const subscribe = vi.fn(async () => ({ toJSON: () => SUB }));
  const registration = {
    pushManager: { getSubscription: vi.fn(async () => null), subscribe },
  };
  const notification = Object.assign(function Notification() {}, {
    permission: "default" as NotificationPermission,
    requestPermission: vi.fn(async () => {
      notification.permission = "granted";
      return "granted" as const;
    }),
  });
  vi.stubGlobal("Notification", notification);
  vi.stubGlobal("PushManager", function PushManager() {});
  Object.defineProperty(navigator, "serviceWorker", {
    configurable: true,
    value: { ready: Promise.resolve(registration) },
  });
  return subscribe;
}

afterEach(() => {
  vi.unstubAllGlobals();
  Reflect.deleteProperty(navigator, "serviceWorker");
});

test("turning on alert notifications saves this device for escalated alerts", async () => {
  const subscribe = browserWithPush();
  const calls = fakeApi({
    "GET /api/v1/auth/push": () => ({
      body: { public_key: "BPublicKeyForTests" },
    }),
    "POST /api/v1/auth/push": () => ({ status: 204, body: null }),
  });
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <AlertToggle />
    </QueryClientProvider>,
  );
  await screen.findByRole("button", { name: /Turn on alert notifications/ });
  await vi.waitFor(() =>
    expect(calls.some((c) => c.path === "/api/v1/auth/push")).toBe(true),
  );
  await userEvent.click(
    screen.getByRole("button", { name: /Turn on alert notifications/ }),
  );
  expect(await screen.findByText("Alert notifications on")).toBeInTheDocument();
  expect(subscribe).toHaveBeenCalled();
  expect(
    calls.find((c) => c.method === "POST" && c.path === "/api/v1/auth/push")
      ?.body,
  ).toEqual(SUB);
});
