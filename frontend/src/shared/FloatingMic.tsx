import { Loader2, Mic, Square } from "lucide-react";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useI18n } from "./i18n";
import { cn } from "./lib/utils";
import type { MicNote } from "./micNote";
import { useVoiceCapture } from "./useVoiceCapture";

type Pos = { right: number; bottom: number };

const SIZE = 64;
const MARGIN = 12;
/** Silences in a row before it stops listening by itself. */
const MAX_MISSES = 3;

function clamp(p: Pos): Pos {
  if (typeof window === "undefined") return p;
  return {
    right: Math.min(Math.max(MARGIN, p.right), window.innerWidth - SIZE - MARGIN),
    bottom: Math.min(Math.max(MARGIN, p.bottom), window.innerHeight - SIZE - MARGIN),
  };
}

function loadPos(key: string, fallback: Pos): Pos {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? "null") as Pos | null;
    if (saved && Number.isFinite(saved.right) && Number.isFinite(saved.bottom)) return clamp(saved);
  } catch {
    // A bad saved value: use the default spot.
  }
  return clamp(fallback);
}

type Props = {
  /** Each finished sentence the doctor says. */
  onText: (text: string) => void;
  /** What the page did with it. */
  note?: MicNote | null;
  label?: string;
  /** First-time hint and the listening prompt. */
  example?: string;
  storageKey?: string;
};

/**
 * One mic for the whole screen. It floats, can be dragged anywhere, and while it is on it keeps
 * listening: each sentence goes to the page, which changes whatever field it is about.
 * Tap again to stop.
 */
export function FloatingMic({
  onText,
  note = null,
  label = "Speak a change",
  example = "“age 70”, “language Hindi”",
  storageKey = "carevoice.floating-mic",
}: Props) {
  const { t } = useI18n("en");
  const [pos, setPos] = useState<Pos>(() => loadPos(storageKey, { right: 16, bottom: 96 }));
  const posRef = useRef(pos);
  useEffect(() => {
    posRef.current = pos;
  }, [pos]);
  const [on, setOn] = useState(false);
  const [used, setUsed] = useState(() => {
    try {
      return localStorage.getItem(`${storageKey}.used`) === "1";
    } catch {
      return false;
    }
  });
  // The first-time hint fades by itself, so it does not sit over a field.
  const [hintGone, setHintGone] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => setHintGone(true), 6000);
    return () => clearTimeout(id);
  }, []);
  const misses = useRef(0);
  const capture = useVoiceCapture({
    lang: "en",
    record: false,
    onResult: (result) => {
      misses.current = 0;
      const text = result.text.trim();
      if (text) onText(text);
    },
    onNotHeard: () => {
      misses.current += 1;
      if (misses.current >= MAX_MISSES) setOn(false);
    },
  });
  const { status, message, insecure, start, stop, clearMessage } = capture;
  const listening = status === "listening";
  const processing = status === "processing";
  // No mic here (blocked, unsupported, plain http): it stays off until tapped again.
  const blocked = insecure || message === "mic.permission_denied" || message === "mic.unsupported";
  const active = on && !blocked;

  // While on, start listening again as soon as the last sentence is done.
  useEffect(() => {
    if (active && status === "idle") void start();
  }, [active, status, start]);

  useEffect(() => {
    const fit = () => setPos((p) => clamp(p));
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, []);

  const toggle = useCallback(() => {
    if (!used) {
      setUsed(true);
      try {
        localStorage.setItem(`${storageKey}.used`, "1");
      } catch {
        // Private mode: the hint just shows again next time.
      }
    }
    if (active) {
      setOn(false);
      if (listening) stop(); // what was said so far still goes through
    } else {
      misses.current = 0;
      clearMessage(); // try again after a "mic blocked" message
      setOn(true);
    }
  }, [active, listening, stop, clearMessage, used, storageKey]);

  // Drag to move; a tap without moving is a click.
  const drag = useRef<{ x: number; y: number; start: Pos; moved: boolean } | null>(null);
  const dragged = useRef(false);

  let bubble: ReactNode = null;
  let tone: MicNote["tone"] | "live" = "live";
  // Words being heard first, then what the page did with the last sentence (with its Undo).
  if (listening && capture.interim) bubble = `“${capture.interim}”`;
  else if (note) {
    bubble = note.text;
    tone = note.tone;
  } else if (listening) bubble = `Listening… say a change, like ${example}.`;
  else if (processing) bubble = t("mic.processing");
  else if (message || insecure) {
    bubble = t(message ?? "mic.insecure");
    tone = "warn";
  } else if (!used && !hintGone) bubble = `Tap and say a change, like ${example}. Drag me anywhere.`;

  const vw = typeof window === "undefined" ? 1000 : window.innerWidth;
  const vh = typeof window === "undefined" ? 1000 : window.innerHeight;
  const above = pos.bottom < vh / 2;
  const alignRight = pos.right < vw / 2;

  return createPortal(
    <div className="fixed z-30" style={{ right: pos.right, bottom: pos.bottom, width: SIZE, height: SIZE }}>
      {bubble && (
        <div
          // The page's answers are announced; the live words and the first-time hint are not.
          role={tone === "warn" ? "alert" : note && bubble === note.text ? "status" : undefined}
          className={cn(
            "absolute w-max max-w-[min(20rem,calc(100vw-24px))] rounded-2xl px-3.5 py-2.5 text-left text-[14px] leading-snug shadow-lg",
            above ? "bottom-full mb-2.5" : "top-full mt-2.5",
            alignRight ? "right-0" : "left-0",
            tone === "live" && "bg-foreground text-background",
            tone === "busy" && "bg-white text-foreground ring-1 ring-black/[0.08]",
            tone === "ok" && "bg-emerald-50 text-emerald-950 ring-1 ring-emerald-300",
            tone === "warn" && "bg-amber-50 text-amber-950 ring-1 ring-amber-300",
          )}
        >
          <div className="flex items-start gap-2">
            {tone === "busy" && <Loader2 className="mt-0.5 size-4 shrink-0 animate-spin" aria-hidden />}
            <div className="min-w-0">{bubble}</div>
          </div>
          {note?.action && bubble === note.text && (
            <button
              type="button"
              onClick={note.action.run}
              className="mt-2 rounded-full bg-white px-3 py-1 text-[13px] font-semibold text-foreground ring-1 ring-black/10 hover:bg-black/[0.03]"
            >
              {note.action.label}
            </button>
          )}
        </div>
      )}
      <button
        type="button"
        aria-pressed={active}
        aria-label={active ? `${t("mic.stop")}: ${label}` : label}
        title={`${label} (drag to move)`}
        disabled={processing && !active}
        onPointerDown={(e) => {
          drag.current = { x: e.clientX, y: e.clientY, start: posRef.current, moved: false };
          e.currentTarget.setPointerCapture?.(e.pointerId);
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) return;
          const dx = e.clientX - d.x;
          const dy = e.clientY - d.y;
          if (!d.moved && Math.hypot(dx, dy) < 6) return;
          d.moved = true;
          setPos(clamp({ right: d.start.right - dx, bottom: d.start.bottom - dy }));
        }}
        onPointerUp={() => {
          if (drag.current?.moved) {
            dragged.current = true;
            try {
              localStorage.setItem(storageKey, JSON.stringify(posRef.current));
            } catch {
              // Not saved: it starts in the default spot next time.
            }
          }
          drag.current = null;
        }}
        onPointerCancel={() => {
          drag.current = null;
        }}
        onClick={() => {
          if (dragged.current) {
            dragged.current = false;
            return;
          }
          toggle();
        }}
        className={cn(
          "relative flex size-full cursor-grab touch-none items-center justify-center rounded-full text-primary-foreground transition-[background,transform,box-shadow] outline-none select-none active:cursor-grabbing",
          "focus-visible:ring-[4px] focus-visible:ring-ring/50 disabled:opacity-60",
          active
            ? "bg-red-600 shadow-[0_10px_30px_-8px_rgb(220_38_38/0.8)]"
            : "bg-gradient-to-b from-[oklch(0.45_0.07_163)] to-primary shadow-[0_12px_30px_-10px_rgb(0_0_0/0.5)] ring-4 ring-white/80 hover:brightness-110",
        )}
      >
        {listening && <span aria-hidden className="absolute inset-0 animate-ping rounded-full bg-red-500/30" />}
        {processing && !listening ? (
          <Loader2 className="size-7 animate-spin" aria-hidden />
        ) : active ? (
          <Square className="size-6 fill-current" aria-hidden />
        ) : (
          <Mic className="size-7" aria-hidden />
        )}
      </button>
    </div>,
    document.body,
  );
}
