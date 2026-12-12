import { renderHook } from "@testing-library/react";
import { afterEach, vi } from "vitest";
import { useAlertNotifier } from "./useAlertNotifier";

afterEach(() => {
  vi.unstubAllGlobals();
  document.title = "CareVoice";
});

test("a new alert puts the count in the tab title and notifies without naming the patient", () => {
  const shown: { title: string; body?: string }[] = [];
  class FakeNotification {
    static permission = "granted";
    constructor(title: string, options?: { body?: string }) {
      shown.push({ title, body: options?.body });
    }
  }
  vi.stubGlobal("Notification", FakeNotification);

  const { rerender } = renderHook(({ n }) => useAlertNotifier(n), {
    initialProps: { n: 1 as number | undefined },
  });
  expect(document.title).toBe("(1) Alert · CareVoice");
  expect(shown).toHaveLength(0); // the alerts already open when the page loads are not "new"

  rerender({ n: 2 });
  expect(document.title).toBe("(2) Alerts · CareVoice");
  expect(shown).toEqual([
    {
      title: "New alert in CareVoice",
      body: "A patient reported a possible warning sign. Open CareVoice to see it.",
    },
  ]);

  rerender({ n: 1 }); // one handled: no new notification
  expect(shown).toHaveLength(1);
  expect(document.title).toBe("(1) Alert · CareVoice");
});
