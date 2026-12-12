import { useQuery } from "@tanstack/react-query";
import { Bell, BellRing } from "lucide-react";
import { useState } from "react";
import { api, unwrap } from "@/shared/api/client";
import { pushSupported, subscribePush } from "@/shared/pwa";

const getStaffPushKey = () => unwrap(api.GET("/api/v1/auth/push"));

async function saveStaffPush(publicKey: string): Promise<void> {
  const sub = await subscribePush(publicKey);
  if (!sub) return;
  const { response } = await api.POST("/api/v1/auth/push", { body: sub });
  if (!response.ok)
    throw new Error(`Could not save alert notifications (${response.status})`);
}

/** Ask once for alert notifications. With web push on, an alert nobody opens also reaches this
 *  device when the tab is closed; otherwise it is a notification while the tab is open. */
export function AlertToggle() {
  const supported = typeof window !== "undefined" && "Notification" in window;
  const [permission, setPermission] = useState(
    supported ? Notification.permission : "denied",
  );
  const key = useQuery({
    queryKey: ["staff-push-key"],
    queryFn: getStaffPushKey,
    enabled: pushSupported(),
    staleTime: Infinity,
  });
  if (!supported) return null;

  const turnOn = async () => {
    const publicKey = key.data?.public_key;
    if (publicKey && pushSupported()) {
      try {
        await saveStaffPush(publicKey);
      } catch {
        // The in-tab notification still works; push can be retried after a reload.
      }
    } else {
      await Notification.requestPermission();
    }
    setPermission(Notification.permission);
  };

  if (permission === "granted") {
    return (
      <p className="flex items-center gap-2 px-2 text-[13px] text-muted-foreground">
        <BellRing className="size-4 text-primary" aria-hidden /> Alert
        notifications on
      </p>
    );
  }
  if (permission === "denied") {
    return (
      <p className="px-2 text-[12.5px] text-muted-foreground">
        Notifications are blocked in this browser. New alerts still chime.
      </p>
    );
  }
  return (
    <button
      type="button"
      onClick={() => void turnOn()}
      className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[13.5px] font-medium text-foreground/75 hover:bg-white/60 hover:text-foreground"
    >
      <Bell className="size-4" aria-hidden /> Turn on alert notifications
    </button>
  );
}
