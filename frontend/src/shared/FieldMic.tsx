import { Loader2, Mic, Square } from "lucide-react";
import { type ReactNode, useState } from "react";
import { useI18n } from "./i18n";
import type { Lang } from "./languages";
import { cn } from "./lib/utils";
import { useVoiceCapture } from "./useVoiceCapture";

type FieldMicProps = {
  /** What the button does, for screen readers: "Speak the patient's name". */
  label: string;
  /** Called with the parsed value when the speech fits the field. */
  onValue: (value: string) => void;
  /** Spoken text -> field value; null when it does not fit (the field is left alone). */
  parse?: (spoken: string) => string | null;
  /** Language to listen in. Staff fields are English (en-IN). */
  lang?: Lang;
  /** Shown when the speech did not fit, e.g. "Say a time, like 8 pm." */
  hint?: string;
  /** sm/md: a round mic beside a field. lg: a pill with words, for a screen's main voice step. */
  size?: "sm" | "md" | "lg";
  /** Words on the lg pill; default "Tap and speak" in the field's language. */
  text?: string;
  className?: string;
};

/** Single-line fields: no trailing full stop from the recogniser ("Ramesh." -> "Ramesh"). */
const plainText = (spoken: string) => spoken.trim().replace(/[.!?।]+$/u, "").trim() || null;

/**
 * A small mic beside any form field: tap, speak, and the field fills in. Uses the same capture
 * as the big mic (browser speech in demo mode, the server's in real mode). Feedback appears in
 * a bubble under the button, so the form does not jump.
 */
export function FieldMic({ label, onValue, parse = plainText, lang = "en", hint, size = "md", text, className }: FieldMicProps) {
  const { t } = useI18n(lang);
  const [miss, setMiss] = useState(false);
  const capture = useVoiceCapture({
    lang,
    record: false,
    onResult: (result) => {
      const value = parse(result.text);
      if (value === null || value === "") {
        setMiss(true);
        return;
      }
      setMiss(false);
      onValue(value);
    },
  });
  const listening = capture.status === "listening";
  const processing = capture.status === "processing";

  let bubble: ReactNode = null;
  if (listening) bubble = capture.interim ? `“${capture.interim}”` : t("mic.listening");
  else if (capture.message || capture.insecure) bubble = t(capture.message ?? "mic.insecure");
  else if (miss) bubble = hint ?? "Sorry, that did not fit this field. Please say it again.";

  const pill = size === "lg";
  const icon = pill ? "size-5" : size === "sm" ? "size-4" : "size-[18px]";

  return (
    <span className={cn("relative inline-flex shrink-0", className)}>
      <button
        type="button"
        onClick={() => {
          setMiss(false);
          capture.toggle();
        }}
        disabled={processing}
        aria-pressed={listening}
        aria-label={listening ? `${t("mic.stop")}: ${label}` : label}
        title={label}
        className={cn(
          // Voice first: the mic is a filled, glowing button, never a faint icon.
          "relative flex items-center justify-center gap-2 rounded-full font-semibold text-primary-foreground transition-all outline-none",
          "focus-visible:ring-[3px] focus-visible:ring-ring/50 active:scale-95 disabled:opacity-60",
          pill ? "h-12 px-5 text-[15px]" : size === "sm" ? "size-9" : "size-11",
          listening
            ? "bg-red-600 shadow-[0_8px_24px_-8px_rgb(220_38_38/0.7)]"
            : "bg-gradient-to-b from-[oklch(0.45_0.07_163)] to-primary ring-4 ring-primary/15 glow-primary hover:brightness-110",
        )}
      >
        {listening && <span aria-hidden className="absolute inset-0 animate-ping rounded-full bg-red-500/30" />}
        {processing ? (
          <Loader2 className={cn(icon, "animate-spin")} aria-hidden />
        ) : listening ? (
          <Square className={cn(icon, "scale-75 fill-current")} aria-hidden />
        ) : (
          <Mic className={icon} aria-hidden />
        )}
        {pill && (
          <span aria-hidden className="whitespace-nowrap">
            {listening ? t("mic.stop") : processing ? t("mic.processing") : (text ?? t("mic.start"))}
          </span>
        )}
      </button>
      {bubble && (
        <span
          role={listening ? undefined : "alert"}
          lang={lang}
          className={cn(
            "absolute top-full right-0 z-20 mt-1.5 w-max max-w-64 rounded-lg px-3 py-2 text-left text-[13px] leading-snug shadow-md",
            listening ? "bg-foreground text-background" : "bg-amber-50 text-amber-950 ring-1 ring-amber-300",
          )}
        >
          {bubble}
        </span>
      )}
    </span>
  );
}

/** A form field with its mic beside it. The first child (the field) takes the space. */
export function WithMic({ children, className, ...mic }: FieldMicProps & { children: ReactNode }) {
  return (
    <div className={cn("flex min-w-0 items-center gap-2 [&>:first-child]:min-w-0 [&>:first-child]:flex-1", className)}>
      {children}
      <FieldMic {...mic} />
    </div>
  );
}
