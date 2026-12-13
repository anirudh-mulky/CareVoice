import { type ReactNode, useEffect, useState } from "react";

/** What the page did with the last thing said, shown in the mic's bubble. */
export type MicNote = {
  tone: "busy" | "ok" | "warn";
  text: ReactNode;
  action?: { label: string; run: () => void };
};

/** A note that clears itself after a few seconds (a "busy" note stays until replaced). */
export function useMicNote(ms = 8000): [MicNote | null, (note: MicNote | null) => void] {
  const [note, setNote] = useState<MicNote | null>(null);
  useEffect(() => {
    if (!note || note.tone === "busy") return;
    const id = setTimeout(() => setNote(null), ms);
    return () => clearTimeout(id);
  }, [note, ms]);
  return [note, setNote];
}

/** Scroll a field into view and flash it, so the doctor sees what their words changed. */
export function showField(id: string) {
  const el = document.getElementById(id);
  if (!el) return;
  const details = el.closest("details");
  if (details && !details.open) details.open = true;
  const box = el.closest<HTMLElement>("[data-field]") ?? el;
  const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  box.scrollIntoView?.({ block: "center", behavior: reduce ? "auto" : "smooth" });
  delete box.dataset.voiceFlash;
  void box.offsetWidth; // restart the animation when the same field changes twice
  box.dataset.voiceFlash = "";
  setTimeout(() => delete box.dataset.voiceFlash, 1800);
}
