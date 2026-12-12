import {
  AlertTriangle,
  CalendarCheck,
  Eye,
  Loader2,
  RefreshCw,
} from "lucide-react";
import { useState } from "react";
import type { DischargeCard } from "@/shared/api/client";
import { AudioPlayer } from "@/shared/AudioPlayer";
import { LANGUAGES, isLang } from "@/shared/languages";
import { Button } from "@/shared/ui/button";
import { previewCard } from "./api";

type Preview = Awaited<ReturnType<typeof previewCard>>;

/**
 * "Preview what the patient gets": the care card exactly as it will be sent, in the
 * patient's language, with its voice note. Built on request (nothing is sent).
 */
export function CardPreview({
  draftId,
  card,
  beforeLoad,
}: {
  draftId: string | null;
  card: DischargeCard;
  /** Finish any pending save first, so the preview shows the latest card. */
  beforeLoad?: () => Promise<unknown>;
}) {
  const [preview, setPreview] = useState<Preview | null>(null);
  const [shownFor, setShownFor] = useState<string>("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const current = JSON.stringify(card);
  const stale = preview !== null && shownFor !== current;
  const langCode = card.language ?? "en";
  const langLabel = isLang(langCode) ? LANGUAGES[langCode].label : langCode;

  const load = async () => {
    if (!draftId) return;
    setBusy(true);
    setError(false);
    try {
      await beforeLoad?.();
      setPreview(await previewCard(draftId));
      setShownFor(current);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  };

  if (!preview) {
    return (
      <div className="flex flex-col items-start gap-3 rounded-[26px] bg-white p-5 shadow-[0_1px_2px_rgb(0_0_0/0.04)]">
        <span className="flex size-10 items-center justify-center rounded-full bg-[oklch(0.93_0.03_150)] text-primary">
          <Eye className="size-5" aria-hidden />
        </span>
        <p className="text-[14.5px] text-foreground/75">
          See exactly what {card.patient_name || "the patient"} will get, in{" "}
          {langLabel}, before you approve.
        </p>
        <Button
          variant="outline"
          size="sm"
          className="rounded-full"
          disabled={!draftId || busy}
          onClick={() => void load()}
        >
          {busy ? (
            <Loader2 className="animate-spin" aria-hidden />
          ) : (
            <Eye aria-hidden />
          )}{" "}
          Preview what the patient gets
        </Button>
        {error && (
          <p role="alert" className="w-full text-[14px] text-red-700">
            Could not build the preview. Try again.
          </p>
        )}
      </div>
    );
  }

  const c = preview.card;
  return (
    <section
      aria-label="Patient preview"
      className="flex flex-col gap-3 rounded-[26px] bg-white p-4 shadow-[0_1px_2px_rgb(0_0_0/0.04)]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[14px] font-semibold">
          What {card.patient_name || "the patient"} gets ·{" "}
          {isLang(c.language) ? LANGUAGES[c.language].label : c.language}
        </p>
        <Button
          variant="ghost"
          size="sm"
          className="rounded-full"
          onClick={() => void load()}
          disabled={busy}
        >
          {busy ? (
            <Loader2 className="animate-spin" aria-hidden />
          ) : (
            <RefreshCw aria-hidden />
          )}
          {stale ? "The card changed: refresh" : "Refresh"}
        </Button>
      </div>
      {!c.translated && (
        <p className="rounded-xl bg-amber-50 px-3 py-2 text-[13.5px] text-amber-900 ring-1 ring-amber-200">
          No verified translation for this template yet: the patient sees
          English.
        </p>
      )}
      <div
        lang={c.language}
        className="mx-auto flex w-full max-w-sm flex-col gap-3 rounded-[28px] bg-[oklch(0.955_0.005_90)] p-4 ring-[6px] ring-[oklch(0.24_0.04_168)]"
      >
        <p className="font-display text-2xl font-medium">{card.patient_name}</p>
        <div className="rounded-2xl border-l-4 border-red-600 bg-red-50 p-3 ring-1 ring-red-100">
          <p className="flex items-start gap-1.5 text-[14px] font-semibold text-red-900">
            <AlertTriangle
              className="mt-0.5 size-4 shrink-0 text-red-600"
              aria-hidden
            />{" "}
            {c.red_flags_title}
          </p>
          <ul className="mt-2 space-y-1 text-[13.5px] text-red-950">
            {c.red_flags.map((f) => (
              <li key={f}>• {f}</li>
            ))}
          </ul>
        </div>
        {c.medicines.length > 0 && (
          <div className="text-[13.5px]">
            <p className="font-semibold">{c.labels.medicines}</p>
            <ul className="mt-1 space-y-1">
              {c.medicines.map((m) => (
                <li key={m.name}>
                  <span lang="en" className="font-medium">
                    {m.name}
                  </span>{" "}
                  <span className="text-muted-foreground">
                    {m.instructions}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
        {c.extras.length > 0 && (
          <div className="text-[13.5px]">
            <p className="font-semibold">{c.labels.extras}</p>
            <ul className="mt-1 space-y-1">
              {c.extras.map((e) => (
                <li key={e.text}>
                  <span lang={e.translated ? c.language : "en"}>{e.text}</span>
                  {!e.translated && (
                    <span className="block text-[12.5px] text-amber-800">
                      Not translated: shown in English
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
        {c.follow_up && (
          <p className="flex items-center gap-2 text-[13.5px]">
            <CalendarCheck className="size-4 text-primary" aria-hidden />{" "}
            {c.follow_up}
          </p>
        )}
        <AudioPlayer
          text={preview.spoken}
          lang={isLang(c.language) ? c.language : "en"}
          labelLang="en"
        />
      </div>
    </section>
  );
}
