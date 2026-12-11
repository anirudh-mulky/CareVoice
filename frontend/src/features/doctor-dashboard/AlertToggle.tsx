import { Bell, BellRing } from "lucide-react";
import { useState } from "react";

/** Ask once for desktop notifications about new alerts (the chime and tab count need no permission). */
export function AlertToggle() {
  const supported = typeof window !== "undefined" && "Notification" in window;
  const [permission, setPermission] = useState(supported ? Notification.permission : "denied");
  if (!supported) return null;
  if (permission === "granted") {
    return (
      <p className="flex items-center gap-2 px-2 text-[13px] text-muted-foreground">
        <BellRing className="size-4 text-primary" aria-hidden /> Alert notifications on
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
      onClick={() => void Notification.requestPermission().then(setPermission)}
      className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[13.5px] font-medium text-foreground/75 hover:bg-white/60 hover:text-foreground"
    >
      <Bell className="size-4" aria-hidden /> Turn on alert notifications
    </button>
  );
}
