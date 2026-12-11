import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, CircleAlert, Loader2, PhoneCall } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { answerTeachback, getTeachback } from "@/features/patient-home/api";
import { usePatient } from "@/features/patient-home/usePatient";
import type { TeachbackResult } from "@/shared/api/client";
import { AudioPlayer } from "@/shared/AudioPlayer";
import { useI18n } from "@/shared/i18n";
import { Button } from "@/shared/ui/button";
import { LOW_CONFIDENCE } from "@/shared/useVoiceCapture";
import { VoiceInput } from "@/shared/VoiceInput";
import { PageSkeleton } from "@/shared/ui/skeleton";

function FlagList({ title, items, tone }: { title: string; items: { id: string; label: string }[]; tone: "ok" | "missed" }) {
  if (items.length === 0) return null;
  const ok = tone === "ok";
  return (
    <section
      className={
        ok ? "rounded-[22px] bg-emerald-50 p-5 ring-1 ring-emerald-200" : "rounded-[22px] bg-amber-50 p-5 ring-2 ring-amber-300"
      }
    >
      <h2 className={ok ? "mb-3 font-semibold text-emerald-900" : "mb-3 font-semibold text-amber-900"}>{title}</h2>
      <ul className="space-y-2.5 text-[16px] leading-snug" data-tone={tone}>
        {items.map((f) => (
          <li key={f.id} className="flex gap-3">
            {ok ? (
              <CheckCircle2 className="mt-1 size-5 shrink-0 text-emerald-700" aria-hidden />
            ) : (
              <CircleAlert className="mt-1 size-5 shrink-0 text-amber-700" aria-hidden />
            )}
            <span>{f.label}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * Spoken teach-back: the app asks when to come back to the hospital, the patient answers by
 * voice (or types), missed warning signs are re-explained aloud, and there are two tries.
 */
export function TeachbackPage() {
  const { token, lang } = usePatient();
  const { t } = useI18n(lang);
  const queryClient = useQueryClient();
  const state = useQuery({ queryKey: ["teachback", token], queryFn: () => getTeachback(token) });
  const [result, setResult] = useState<TeachbackResult | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  if (state.isPending) return <PageSkeleton label={t("patient.loading")} blocks={2} />;
  if (state.isError) return <p role="alert">{t("teachback.error")}</p>;
  const data = state.data;

  const submit = async (text: string) => {
    setBusy(true);
    setError(false);
    setSaid(text);
    try {
      setResult(await answerTeachback(token, text, lang));
      for (const key of [
        ["teachback", token],
        ["patient", token],
        ["patient-messages", token],
      ]) {
        void queryClient.invalidateQueries({ queryKey: key });
      }
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  };

  // The latest result: from this visit, or from an earlier visit (state.last).
  const shown = result ?? data.last;
  const done = result ? result.outcome !== "try_again" : data.complete;
  const tryNumber = (result?.try_number ?? data.tries_used) + 1;
  const understood = done && (shown ? shown.outcome === "understood" : data.discharge_status === "understood");

  return (
    <>
      <h1 className="px-1 pt-2 font-display text-[36px] leading-[1.05] font-medium tracking-[-0.02em]">{t("teachback.title")}</h1>

      {said && (
        <p className="rounded-[22px] rounded-br-md bg-white p-4 text-[17px] shadow-[0_1px_2px_rgb(0_0_0/0.04)]">
          <span className="block text-[14px] font-semibold text-foreground/75">{t("teachback.you_said")}</span>“{said}”
        </p>
      )}

      {shown && (
        <>
          <FlagList title={t("teachback.named")} items={shown.mentioned} tone="ok" />
          <FlagList title={t("teachback.missed")} items={shown.missed} tone="missed" />
          <div className="rounded-[22px] bg-white p-5 shadow-[0_1px_2px_rgb(0_0_0/0.04)]">
            <p className="mb-3 text-[17px] leading-snug">{shown.reply}</p>
            <AudioPlayer key={`${shown.try_number}-${shown.outcome}`} text={shown.reply} lang={lang} autoPlay={!!result} />
          </div>
        </>
      )}

      {!done && (
        <section className="relative flex min-h-[420px] flex-1 flex-col items-center justify-center gap-5 overflow-hidden rounded-[28px] bg-[oklch(0.93_0.03_150)] px-5 py-10 text-center">
          <span
            aria-hidden
            className="animate-float pointer-events-none absolute -top-12 -right-10 size-40 rounded-full bg-[oklch(0.86_0.1_80)] opacity-50"
          />
          <span
            aria-hidden
            className="pointer-events-none absolute -bottom-24 -left-16 size-56 rounded-full bg-[oklch(0.39_0.065_163)] opacity-[0.12]"
          />
          <p className="relative rounded-full bg-white/70 px-3 py-1 text-[14px] font-semibold text-foreground/80">
            {t("teachback.try", { n: tryNumber, max: data.max_tries })}
          </p>
          <h2 className="relative max-w-[28ch] text-[21px] leading-snug font-semibold">
            {shown ? t("teachback.try_again") : data.question}
          </h2>
          {!shown && (
            <div className="relative">
              <AudioPlayer text={data.question} lang={lang} autoPlay />
            </div>
          )}
          {busy ? (
            <p className="flex items-center gap-2 py-10">
              <Loader2 className="size-5 animate-spin" aria-hidden /> {t("teachback.checking")}
            </p>
          ) : (
            <div className="relative w-full [&>div>div:first-child>button]:size-32 [&>div>div:first-child>button]:shadow-[0_0_0_12px_rgb(255_255_255/0.55),0_0_0_26px_rgb(255_255_255/0.25)] [&>div>div:first-child>button_svg]:size-12 [&>div>div:first-child>span]:size-32">
              <VoiceInput key={tryNumber} lang={lang} minConfidence={LOW_CONFIDENCE} onText={(text) => void submit(text)} />
            </div>
          )}
          {error && (
            <p role="alert" className="relative rounded-2xl bg-amber-50 px-4 py-3 text-amber-900 ring-1 ring-amber-200">
              {t("teachback.error")}
            </p>
          )}
        </section>
      )}

      {done && (
        <section className="flex flex-1 flex-col items-center justify-center gap-4 rounded-[28px] bg-[oklch(0.93_0.03_150)] px-5 py-10 text-center">
          {understood ? (
            <CheckCircle2 className="size-14 text-emerald-600" aria-hidden />
          ) : (
            <PhoneCall className="size-14 text-amber-600" aria-hidden />
          )}
          <p role="status" className="max-w-[28ch] font-display text-[26px] leading-tight font-medium">
            {understood ? t("teachback.understood") : t("teachback.followup")}
          </p>
          <Button asChild size="lg" className="min-h-14 w-full text-lg sm:w-auto">
            <Link to={`/p/${token}`}>{t("teachback.back")}</Link>
          </Button>
        </section>
      )}
    </>
  );
}
