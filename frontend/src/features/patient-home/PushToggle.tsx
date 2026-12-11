import { useQuery } from "@tanstack/react-query";
import { Bell, BellOff, Check } from "lucide-react";
import { useEffect, useState } from "react";
import { useI18n } from "@/shared/i18n";
import type { Lang } from "@/shared/languages";
import { currentPush, pushSupported, subscribePush } from "@/shared/pwa";
import { getPushKey, savePush } from "./api";

type State = "idle" | "busy" | "on" | "blocked" | "failed";

/** "Turn on reminders": reminders then pop up on this phone, even with the browser closed.
 *  Hidden when the browser cannot do push or the server has web push turned off. */
export function PushToggle({ token, lang }: { token: string; lang: Lang }) {
  const { t } = useI18n(lang);
  const supported = pushSupported();
  const key = useQuery({
    queryKey: ["push-key", token],
    queryFn: () => getPushKey(token),
    enabled: supported,
    staleTime: Infinity,
  });
  const [state, setState] = useState<State>(() =>
    supported && typeof Notification !== "undefined" && Notification.permission === "denied" ? "blocked" : "idle",
  );

  useEffect(() => {
    if (!supported) return;
    void currentPush().then((endpoint) => {
      if (endpoint && Notification.permission === "granted") setState("on");
    });
  }, [supported]);

  const publicKey = key.data?.public_key;
  if (!supported || !publicKey) return null;

  const turnOn = async () => {
    setState("busy");
    try {
      const sub = await subscribePush(publicKey);
      if (!sub) return setState(Notification.permission === "denied" ? "blocked" : "idle");
      await savePush(token, sub);
      setState("on");
    } catch {
      setState("failed");
    }
  };

  if (state === "on")
    return (
      <p role="status" className="flex items-center gap-2 rounded-[22px] bg-white px-4 py-3.5 text-[16px] font-medium">
        <Check className="size-5 text-primary" aria-hidden /> {t("patient.push_on")}
      </p>
    );
  if (state === "blocked")
    return (
      <p role="status" className="flex items-center gap-2 rounded-[22px] bg-white px-4 py-3.5 text-[15px] text-foreground/80">
        <BellOff className="size-5 shrink-0 text-foreground/60" aria-hidden /> {t("patient.push_blocked")}
      </p>
    );
  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        onClick={() => void turnOn()}
        disabled={state === "busy"}
        className="flex min-h-14 items-center justify-center gap-2.5 rounded-full bg-primary px-5 text-[17px] font-semibold text-primary-foreground disabled:opacity-70"
      >
        <Bell className="size-5" aria-hidden /> {t("patient.push_turn_on")}
      </button>
      {state === "failed" && <p className="px-2 text-[14.5px] text-red-800">{t("patient.push_failed")}</p>}
    </div>
  );
}
