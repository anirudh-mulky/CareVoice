import { useEffect, useRef } from "react";

const BASE_TITLE = "CareVoice";

/** A short two-tone chime (Web Audio; silent if the browser has not allowed sound yet). */
function chime(): void {
  try {
    const Ctx =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    [880, 660].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = freq;
      const start = ctx.currentTime + i * 0.18;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.25, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.16);
      osc.connect(gain).connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.17);
    });
    setTimeout(() => void ctx.close(), 600);
  } catch {
    // no audio: the title and badge still show it
  }
}

/**
 * When the number of open alerts goes up while the app is open: chime, show the count in the
 * tab title, and (if the doctor allowed it) a desktop notification. The notification names no
 * patient, so nothing private shows on a locked screen.
 */
export function useAlertNotifier(count: number | undefined): void {
  const previous = useRef<number | undefined>(undefined);

  useEffect(() => {
    if (count === undefined) return;
    document.title =
      count > 0
        ? `(${count}) Alert${count === 1 ? "" : "s"} · ${BASE_TITLE}`
        : BASE_TITLE;
    const before = previous.current;
    previous.current = count;
    if (before === undefined || count <= before) return; // first load, or fewer alerts
    chime();
    if ("Notification" in window && Notification.permission === "granted") {
      new Notification("New alert in CareVoice", {
        body: "A patient reported a possible warning sign. Open CareVoice to see it.",
        tag: "carevoice-alert",
      });
    }
  }, [count]);

  useEffect(() => () => void (document.title = BASE_TITLE), []);
}
