import { useQueryClient } from "@tanstack/react-query";
import { Check, CheckCircle2, CloudOff, Languages, Loader2, Siren, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { changeLanguage, getMessages } from "@/features/patient-home/api";
import { usePatient } from "@/features/patient-home/usePatient";
import type { ChatMessage, ConfirmOut, ReadBack } from "@/shared/api/client";
import { AudioPlayer } from "@/shared/AudioPlayer";
import { useI18n } from "@/shared/i18n";
import { LANGUAGES, isLang } from "@/shared/languages";
import { enqueue, isOffline, pending, remove } from "@/shared/offlineQueue";
import { FieldMic } from "@/shared/FieldMic";
import { cn } from "@/shared/lib/utils";
import { Button } from "@/shared/ui/button";
import { type CaptureResult, LOW_CONFIDENCE } from "@/shared/useVoiceCapture";
import { FAILURES_BEFORE_FALLBACK, VoiceInput } from "@/shared/VoiceInput";
import { confirmReport, createIconReport, createReport, uploadAudio } from "./api";
import { SymptomIcons } from "./SymptomIcons";

type Step = "speak" | "confirm" | "sent";

/**
 * Patient (or carer) reports a problem by voice: speak -> hear the read-back in their own
 * language -> yes sends the English report to the doctor, no asks them to say it again.
 */
export function PatientReportPage() {
  const { token, lang, home } = usePatient();
  const { t } = useI18n(lang);
  const queryClient = useQueryClient();
  const [step, setStep] = useState<Step>("speak");
  const [readBack, setReadBack] = useState<ReadBack | null>(null);
  const [notice, setNotice] = useState<ConfirmOut | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [round, setRound] = useState(0);
  const [safety, setSafety] = useState<ChatMessage | null>(null);
  const [rejections, setRejections] = useState(0);
  const [queued, setQueued] = useState(false);
  const [sendingQueued, setSendingQueued] = useState(false);

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(false);
    try {
      await work();
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  };

  const showReadBack = (out: ReadBack) => {
    setReadBack(out);
    setNotice(null);
    setStep("confirm");
  };

  const onSpoken = (text: string, result?: CaptureResult) =>
    run(async () => {
      try {
        const out = await createReport(token, text, lang, result?.confidence);
        if (result?.recording) void uploadAudio(token, out.report_id, result.recording);
        showReadBack(out);
      } catch (err) {
        if (!isOffline(err)) throw err;
        // No network: keep what they said (and the recording) and send it when back online.
        await enqueue({
          token,
          transcript: text,
          language: lang,
          confidence: result?.confidence ?? null,
          audio: result?.recording?.blob,
          mimeType: result?.recording?.mimeType,
        });
        setQueued(true);
      }
    });

  const onIcons = (icons: string[]) => run(async () => showReadBack(await createIconReport(token, icons, lang)));

  // Send anything saved while offline: on opening this screen and when the network returns.
  const flush = useCallback(async () => {
    const [first] = await pending(token);
    if (!first) return;
    setSendingQueued(true);
    try {
      const out = await createReport(token, first.transcript, first.language, first.confidence);
      if (first.audio) {
        void uploadAudio(token, out.report_id, {
          blob: first.audio,
          mimeType: first.mimeType ?? "audio/webm",
          durationMs: 0,
          peakRms: 0,
          check: { ok: true },
        });
      }
      await remove(first.id);
      setQueued((await pending(token)).length > 0);
      showReadBack(out);
    } catch {
      setQueued(true); // still offline: try again later
    } finally {
      setSendingQueued(false);
    }
  }, [token]);

  useEffect(() => {
    const first = setTimeout(() => void flush(), 0);
    const online = () => void flush();
    globalThis.addEventListener("online", online);
    return () => {
      clearTimeout(first);
      globalThis.removeEventListener("online", online);
    };
  }, [flush]);

  const switchLanguage = (code: string) =>
    run(async () => {
      await changeLanguage(token, { language: code });
      await queryClient.invalidateQueries({ queryKey: ["patient", token] });
    });

  const answer = (body: { answer?: boolean; transcript?: string }) =>
    run(async () => {
      if (!readBack) return;
      const before = new Set((await getMessages(token).catch(() => [])).map((m) => m.id));
      const out = await confirmReport(token, readBack.report_id, body);
      setNotice(out);
      if (out.outcome === "sent") {
        // A red flag sends an automatic safety message: show and say it straight away.
        const after = await getMessages(token).catch(() => []);
        setSafety(after.find((m) => m.kind === "safety" && !before.has(m.id)) ?? null);
        setStep("sent");
        void queryClient.invalidateQueries({ queryKey: ["patient-messages", token] });
        void queryClient.invalidateQueries({ queryKey: ["patient", token] });
      } else if (out.outcome === "say_again") {
        setRejections((n) => n + 1);
        setReadBack(null);
        setRound((n) => n + 1);
        setStep("speak");
      }
    });

  const reset = () => {
    setStep("speak");
    setReadBack(null);
    setNotice(null);
    setSafety(null);
    setRound((n) => n + 1);
  };

  const stage = step === "speak" ? 0 : step === "confirm" ? 1 : 2;
  return (
    <>
      <div className="px-1 pt-2">
        {/* Where they are: speak, hear it back, sent. Dots only, so no extra words to translate. */}
        <ol aria-hidden className="mb-3 flex items-center gap-1.5">
          {[0, 1, 2].map((i) => (
            <li
              key={i}
              className={cn(
                "h-1.5 rounded-full transition-all duration-500",
                i === stage ? "w-8 bg-primary" : i < stage ? "w-3 bg-primary/60" : "w-3 bg-black/15",
              )}
            />
          ))}
        </ol>
        <h1 className="font-display text-[36px] leading-[1.05] font-medium tracking-[-0.02em]">{t("report.title")}</h1>
        {home.viewer.type === "carer" && (
          <p className="mt-3 rounded-2xl bg-white px-4 py-3 text-base shadow-[0_1px_2px_rgb(0_0_0/0.04)]">
            {t("report.carer_note", { patient: home.patient_name })}
          </p>
        )}
      </div>

      {notice && notice.outcome !== "sent" && (
        <div role="status" className="flex flex-col gap-2 rounded-[22px] bg-amber-50 p-4 text-amber-950 ring-1 ring-amber-200">
          <p>{notice.message}</p>
          <AudioPlayer key={`${notice.report_id}-${notice.outcome}`} text={notice.message} lang={lang} autoPlay />
        </div>
      )}

      {queued && (
        <p role="status" className="flex items-start gap-2 rounded-[22px] bg-sky-50 p-4 text-sky-950 ring-1 ring-sky-200">
          <CloudOff className="mt-1 size-5 shrink-0" aria-hidden />
          {sendingQueued ? t("offline.sending") : t("offline.queued")}
        </p>
      )}

      {busy && (
        <p className="flex flex-1 items-center justify-center gap-2 rounded-[26px] bg-white py-16 text-[17px] shadow-[0_1px_2px_rgb(0_0_0/0.04)]">
          <Loader2 className="size-5 animate-spin" aria-hidden /> {t("report.checking")}
        </p>
      )}

      {!busy && step === "speak" && (
        <section className="relative flex min-h-[440px] flex-1 flex-col items-center justify-center gap-6 overflow-hidden rounded-[28px] bg-[oklch(0.93_0.03_150)] px-5 py-10 text-center">
          <div aria-hidden className="pointer-events-none absolute inset-0">
            <span className="animate-float absolute -top-12 -right-10 size-40 rounded-full bg-[oklch(0.86_0.1_80)] opacity-50" />
            <span className="animate-float absolute -bottom-24 -left-16 size-56 rounded-full bg-[oklch(0.39_0.065_163)] opacity-[0.14] [animation-delay:-5s]" />
            <span className="absolute -right-6 -bottom-4 h-20 w-36 rounded-t-full bg-[oklch(0.72_0.1_40)] opacity-25" />
          </div>
          <p className="relative max-w-[26ch] text-[18px] leading-snug text-foreground/80">{t("report.hint")}</p>
          <div className="relative w-full [&>div>div:first-child>button]:size-36 [&>div>div:first-child>button]:shadow-[0_0_0_14px_rgb(255_255_255/0.55),0_0_0_30px_rgb(255_255_255/0.25),0_20px_40px_-12px_oklch(0.39_0.065_163/0.6)] [&>div>div:first-child>button_svg]:size-14 [&>div>div:first-child>span]:size-36">
            <VoiceInput
              key={round}
              lang={lang}
              record
              minConfidence={LOW_CONFIDENCE}
              onText={(text, d) => void onSpoken(text, d.result)}
              fallback={
                rejections < FAILURES_BEFORE_FALLBACK && (
                  <SymptomIcons lang={lang} phone={home.hospital.phone} onSend={(icons) => void onIcons(icons)} />
                )
              }
            />
          </div>
          {/* Said "no" to the read-back twice: offer the icons straight away. */}
          {rejections >= FAILURES_BEFORE_FALLBACK && (
            <SymptomIcons lang={lang} phone={home.hospital.phone} onSend={(icons) => void onIcons(icons)} />
          )}
        </section>
      )}

      {!busy && step === "confirm" && readBack && (
        <section className="flex flex-1 flex-col gap-5 rounded-[28px] bg-white p-5 shadow-[0_1px_2px_rgb(0_0_0/0.04)] sm:p-6">
          <h2 className="text-[20px] font-semibold">{t("report.is_this_right")}</h2>
          <p
            className="rounded-[22px] rounded-tl-md bg-[oklch(0.93_0.03_150)] p-5 text-[21px] leading-snug"
            lang={readBack.language}
          >
            {readBack.read_back}
          </p>
          <AudioPlayer
            key={readBack.report_id}
            text={readBack.read_back}
            lang={isLang(readBack.language) ? readBack.language : lang}
            autoPlay
          />
          {readBack.suggested_language && isLang(readBack.suggested_language) && readBack.suggested_language !== lang && (
            <div className="flex flex-col items-start gap-2 rounded-2xl bg-[oklch(0.965_0.004_90)] p-4">
              <p>{t("language.spoke_other", { language: LANGUAGES[readBack.suggested_language].label })}</p>
              <Button
                variant="outline"
                className="rounded-full bg-white"
                onClick={() => readBack.suggested_language && void switchLanguage(readBack.suggested_language)}
              >
                <Languages aria-hidden /> {t("language.use", { language: LANGUAGES[readBack.suggested_language].label })}
              </Button>
            </div>
          )}
          <div className="mt-auto grid gap-3 sm:grid-cols-2">
            <Button
              size="lg"
              className="h-auto min-h-16 rounded-full text-lg whitespace-normal shadow-[0_14px_30px_-14px_oklch(0.39_0.065_163/0.8)]"
              onClick={() => answer({ answer: true })}
            >
              <Check aria-hidden /> {t("report.yes")}
            </Button>
            <Button
              size="lg"
              variant="outline"
              className="h-auto min-h-16 rounded-full bg-white text-lg whitespace-normal"
              onClick={() => answer({ answer: false })}
            >
              <X aria-hidden /> {t("report.no")}
            </Button>
          </div>
          <div className="flex justify-center">
            <FieldMic
              key={`yn-${readBack.report_id}`}
              size="lg"
              lang={lang}
              label={t("report.say_yes_no")}
              text={t("report.say_yes_no")}
              onValue={(text) => answer({ transcript: text })}
            />
          </div>
        </section>
      )}

      {!busy && step === "sent" && safety && (
        <section
          role="alert"
          className="flex flex-col gap-3 rounded-[26px] bg-[oklch(0.5_0.19_27)] p-5 text-white shadow-[0_18px_40px_-18px_oklch(0.5_0.19_27/0.8)]"
        >
          <h2 className="flex items-center gap-2 text-xl font-bold">
            <Siren className="size-6 shrink-0" aria-hidden /> {t("patient.alert_title")}
          </h2>
          <p>{safety.text}</p>
          <AudioPlayer text={safety.text} lang={lang} autoPlay />
        </section>
      )}

      {!busy && step === "sent" && notice && (
        <section className="relative flex flex-1 flex-col items-center justify-center gap-4 overflow-hidden rounded-[28px] bg-[oklch(0.93_0.03_150)] px-5 py-10 text-center">
          <span
            aria-hidden
            className="animate-float absolute -top-10 -right-8 size-32 rounded-full bg-[oklch(0.86_0.1_80)] opacity-50"
          />
          <span className="relative flex size-20 items-center justify-center rounded-full bg-white shadow-[0_0_0_12px_rgb(255_255_255/0.5)]">
            <CheckCircle2 className="size-11 text-emerald-600" aria-hidden />
          </span>
          <h2 className="relative font-display text-[28px] leading-tight font-medium">{t("report.sent_title")}</h2>
          <p role="status" className="relative max-w-[30ch] text-[17px] text-foreground/80">
            {notice.message}
          </p>
          <AudioPlayer text={notice.message} lang={lang} autoPlay={!safety} />
          <div className="relative flex w-full flex-col justify-center gap-2 sm:w-auto sm:flex-row">
            <Button size="lg" variant="outline" className="min-h-14 rounded-full bg-white text-lg" onClick={reset}>
              {t("report.another")}
            </Button>
            <Button asChild size="lg" className="min-h-14 rounded-full text-lg">
              <Link to={`/p/${token}`}>{t("report.back")}</Link>
            </Button>
          </div>
        </section>
      )}

      {error && (
        <p role="alert" className="rounded-[22px] bg-red-50 px-4 py-3 text-red-900 ring-1 ring-red-200">
          {t("report.error")}
        </p>
      )}
    </>
  );
}
