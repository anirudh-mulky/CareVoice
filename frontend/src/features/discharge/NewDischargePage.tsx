import { UncheckedNote } from "@/shared/TranslationCheck";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  Camera,
  CheckCircle2,
  ClipboardCheck,
  Loader2,
  MessageCircleQuestion,
  Mic,
  RotateCcw,
  Send,
  ShieldCheck,
  Smartphone,
  Sparkles,
  UserCheck,
  Volume2,
} from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { DeleteDraft } from "@/features/doctor-dashboard/DeleteDraft";
import {
  ApiError,
  type DischargeCard,
  type DischargeOut,
  type ExtractResponse,
} from "@/shared/api/client";
import { useDebouncedCallback } from "@/shared/hooks/useDebouncedCallback";
import { LANGUAGES, isLang } from "@/shared/languages";
import { cn } from "@/shared/lib/utils";
import { Button } from "@/shared/ui/button";
import { FloatingMic } from "@/shared/FloatingMic";
import { showField, useMicNote } from "@/shared/micNote";
import { PhoneZoom } from "@/shared/PhoneZoom";
import { toast } from "@/shared/toast";
import { VoiceInput } from "@/shared/VoiceInput";
import {
  approveDischarge,
  type Consent,
  createDraft,
  dischargeTemplates,
  extractDischarge,
  getDischarge,
  extractSummary,
  extractSummaryPages,
  saveSummaryPages,
  updateDraft,
} from "./api";
import { WaitingForPhone } from "@/features/capture/WaitingForPhone";
import { CardPreview } from "./CardPreview";
import { DischargeCardForm, type Hints } from "./DischargeCardForm";
import { afterRemovingExtra } from "./unclear";
import { DischargeSteps } from "./DischargeSteps";
import { PatientLinks } from "./PatientLinks";
import { SUMMARY_STEPS, SummaryCapture } from "./SummaryCapture";
import { applySpoken } from "./voiceCommands";

const EXAMPLE =
  "Ramesh, 68, cataract right eye, standard template, diabetic so check sugar daily, language Kannada.";
const SAY = [
  "Name and age",
  "Template",
  "Side (if any)",
  "Language",
  "Anything extra",
];
const NEXT = [
  {
    icon: Volume2,
    text: "They hear the care card in their language, warning signs first.",
  },
  {
    icon: MessageCircleQuestion,
    text: "The app checks they understood the warning signs (teach-back).",
  },
  {
    icon: ClipboardCheck,
    text: "Their symptom reports reach your dashboard in English.",
  },
];

type Phase = "dictate" | "review" | "sent";
type Mode = "summary" | "phone" | "dictate";
const READ_VIA: Record<string, string> = {
  case_record: "Made from the case record",
  photo: "Read from a photo of the summary",
  pdf_text: "Read from the summary's PDF",
  text: "Read from the summary's text",
};
type Busy = "extracting" | "saving" | "approving" | null;

function newKey(): string {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;
}

function unclearFrom(err: unknown): string[] | null {
  if (
    err instanceof ApiError &&
    err.details &&
    typeof err.details === "object" &&
    "unclear_fields" in err.details
  ) {
    const fields = (err.details as { unclear_fields: unknown }).unclear_fields;
    return Array.isArray(fields) ? fields.map(String) : null;
  }
  return null;
}

/** Doctor dictates one sentence -> editable card -> fix anything yellow -> Approve. */
export function NewDischargePage() {
  const queryClient = useQueryClient();
  const templates = useQuery({
    queryKey: ["discharge-templates"],
    queryFn: dischargeTemplates,
  });

  const [phase, setPhase] = useState<Phase>("dictate");
  // The signed summary is the source of truth; dictation stays for what it does not say.
  const [mode, setMode] = useState<Mode>("summary");
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState<string | null>(null);
  const [extracted, setExtracted] = useState<ExtractResponse | null>(null);
  const [card, setCard] = useState<DischargeCard | null>(null);
  const [unclear, setUnclear] = useState<string[]>([]);
  const [hints, setHints] = useState<Hints>({});
  const [draftId, setDraftId] = useState<string | null>(null);
  const navigate = useNavigate();
  const [sent, setSent] = useState<DischargeOut | null>(null);
  // Consent already on file for this patient: no new answer needed.
  const [consented, setConsented] = useState(false);
  const [consent, setConsent] = useState<Partial<Consent>>({});
  const approveKey = useRef(newKey());
  const draftRef = useRef<string | null>(null);
  // The latest card, for the floating mic's sentences (which may come between renders) and
  // to tell whether a save's answer is still about the card on screen.
  const cardRef = useRef<DischargeCard | null>(null);
  // Photos of the summary just read: kept with the draft once it exists.
  const pagesRef = useRef<Blob[] | null>(null);

  const applyServer = (out: DischargeOut) => {
    draftRef.current = out.id;
    setDraftId(out.id);
    setUnclear(out.unclear_fields);
    setHints(out.hints ?? {});
    setConsented(out.patient.consented ?? false);
  };

  // A draft made from a case record (or reopened): ?draft=<id>, with what to show while checking.
  const [params] = useSearchParams();
  const location = useLocation();
  const draftParam = params.get("draft");
  const opened = useRef<string | null>(null);
  useEffect(() => {
    if (!draftParam || opened.current === draftParam) return;
    opened.current = draftParam;
    const given = (
      location.state as {
        handoff?: { discharge: DischargeOut; read: ExtractResponse };
      } | null
    )?.handoff;
    void (async () => {
      setBusy("extracting");
      try {
        const discharge =
          given?.discharge.id === draftParam
            ? given.discharge
            : await getDischarge(draftParam);
        const read: ExtractResponse =
          given?.discharge.id === draftParam
            ? given.read
            : {
                transcript: discharge.card.summary_text ?? "",
                matched_patient: null,
                card: discharge.card,
                unclear_fields: discharge.unclear_fields,
                hints: discharge.hints,
                source: "case_record",
                needs_review: false,
                read_via:
                  discharge.card.source === "summary"
                    ? "case_record"
                    : "dictation",
                notes: [],
              };
        if (discharge.status !== "draft") {
          setSent(discharge);
          setPhase("sent");
          return;
        }
        setExtracted(read);
        setCard(discharge.card);
        applyServer(discharge);
        setUnclear(read.unclear_fields);
        setPhase("review");
      } catch (err) {
        setError(
          err instanceof Error ? err.message : "Could not open that draft.",
        );
      } finally {
        setBusy(null);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftParam]);

  /** Save the summary's photos with the new draft. A failure never stops the discharge. */
  const keepPages = async (id: string) => {
    const pages = pagesRef.current;
    pagesRef.current = null;
    if (!pages?.length) return;
    try {
      await saveSummaryPages(id, pages);
    } catch {
      toast("The summary photos could not be saved. The card is fine; photograph the pages again to keep them.", "error");
    }
  };

  /** Save the card: create the draft once it has a name and template, then update it. */
  const save = async (next: DischargeCard) => {
    setBusy("saving");
    setError(null);
    try {
      if (draftRef.current) {
        const out = await updateDraft(draftRef.current, next);
        if (cardRef.current === next) applyServer(out);
        else draftRef.current = out.id; // the card changed meanwhile: its own save answers
      }
      // No draft until the language is chosen: the server would otherwise save the patient as English.
      else if (next.patient_name && next.template_id && next.language) {
        const out = await createDraft(next);
        applyServer(out);
        void keepPages(out.id);
      }
    } catch (err) {
      const fields = unclearFrom(err);
      if (fields) setUnclear(fields);
      else setError(err instanceof Error ? err.message : "Could not save");
    } finally {
      setBusy(null);
    }
  };
  const debouncedSave = useDebouncedCallback(save, 600);

  const onDictated = (text: string) => {
    pagesRef.current = null;
    return onExtracted(() => extractDischarge(text));
  };
  const onSummary = (body: Blob | string, contentType: string) => {
    pagesRef.current = typeof body !== "string" && contentType !== "text/plain" ? [body] : null;
    return onExtracted(() => extractSummary(body, contentType));
  };
  const onSummaryPages = (pages: Blob[]) => {
    pagesRef.current = pages;
    return onExtracted(() => extractSummaryPages(pages));
  };

  const onExtracted = async (read: () => Promise<ExtractResponse>) => {
    setBusy("extracting");
    setError(null);
    try {
      const result = await read();
      setExtracted(result);
      setCard(result.card);
      setUnclear(result.unclear_fields);
      setHints(result.hints ?? {});
      setPhase("review");
      setBusy(null);
      draftRef.current = null;
      setDraftId(null);
      approveKey.current = newKey();
      await save(result.card); // the server's check replaces the extractor's list
    } catch (err) {
      setBusy(null);
      setError(
        err instanceof Error
          ? err.message
          : "Could not read that. Try again or type it.",
      );
    }
  };

  useEffect(() => {
    cardRef.current = card;
  }, [card]);
  const onEdit = (next: DischargeCard) => {
    cardRef.current = next;
    setCard(next);
    debouncedSave.call(next);
  };

  // The floating mic: each sentence changes the fields it names ("age 70, language Hindi").
  const [micNote, setMicNote] = useMicNote();
  const onSpoken = (text: string) => {
    const current = cardRef.current;
    if (!current) return;
    const { card: next, changes, missed } = applySpoken(
      text,
      current,
      templates.data ?? [],
    );
    if (changes.length === 0) {
      setMicNote({
        tone: "warn",
        text: (
          <>
            “{text}”: {missed.length ? `the ${missed.join(", ")} did not fit.` : "I could not tell which field."}{" "}
            Name the field, like “age 70” or “carer phone 98450 12345”.
          </>
        ),
      });
      return;
    }
    onEdit(next);
    setMicNote({
      tone: "ok",
      text: (
        <ul className="flex flex-col gap-0.5">
          {changes.map((c) => (
            <li key={c.id}>
              <span className="font-semibold">{c.label}:</span> {c.value}
            </li>
          ))}
          {missed.length > 0 && (
            <li className="text-amber-900">Did not fit: {missed.join(", ")}</li>
          )}
        </ul>
      ),
      action: { label: "Undo", run: () => { onEdit(current); setMicNote(null); } },
    });
    // After React has drawn a new instruction row, show the first field that changed.
    requestAnimationFrame(() => showField(changes[0]!.id));
  };

  const approve = async () => {
    await debouncedSave.flush();
    if (!draftRef.current) return;
    setBusy("approving");
    setError(null);
    try {
      const given =
        consent.consent_by && consent.consent_method
          ? (consent as Consent)
          : null;
      const result = await approveDischarge(
        draftRef.current,
        approveKey.current,
        consented ? null : given,
      );
      setSent(result.discharge);
      setPhase("sent");
      void queryClient.invalidateQueries({ queryKey: ["discharges"] });
    } catch (err) {
      const fields = unclearFrom(err);
      if (fields) setUnclear(fields);
      else setError(err instanceof Error ? err.message : "Could not approve");
    } finally {
      setBusy(null);
    }
  };

  const restart = () => {
    setPhase("dictate");
    setCard(null);
    setExtracted(null);
    setUnclear([]);
    setConsent({});
    setConsented(false);
    setDraftId(null);
    draftRef.current = null;
    setSent(null);
    setError(null);
  };

  if (phase === "sent" && sent) {
    const lang = sent.patient.preferred_language;
    return (
      <div className="flex flex-1 flex-col gap-6">
        <PageHeader steps={<DischargeSteps current={3} />} />
        <div className="grid flex-1 items-start gap-6 xl:grid-cols-[minmax(0,1fr)_24rem]">
          <section className="relative flex flex-col items-center gap-5 overflow-hidden rounded-[26px] bg-white px-5 py-10 text-center shadow-[0_1px_2px_rgb(0_0_0/0.04)] sm:px-10">
            <Shapes />
            <span className="relative flex size-20 items-center justify-center rounded-full bg-emerald-100 ring-8 ring-emerald-50">
              <CheckCircle2 className="size-10 text-emerald-700" aria-hidden />
            </span>
            <h1 className="relative font-display text-[34px] leading-tight font-medium tracking-[-0.02em] sm:text-[44px]">
              Discharge approved
            </h1>
            <p className="relative max-w-md text-[16px] text-foreground/70">
              {sent.patient.name}'s care card was sent in{" "}
              {isLang(lang) ? LANGUAGES[lang].label : lang} to the patient and
              their carer. In a hospital these links go out by WhatsApp or SMS.
            </p>
            <div className="relative w-full max-w-xl text-left">
              <PatientLinks dischargeId={sent.id} />
            </div>
            <div className="relative flex w-full flex-col justify-center gap-2 pt-2 sm:w-auto sm:flex-row">
              <Button
                onClick={restart}
                size="lg"
                className="h-12 rounded-full px-6"
              >
                <Mic /> Discharge another patient
              </Button>
              <Button
                asChild
                variant="outline"
                size="lg"
                className="h-12 rounded-full bg-white px-6"
              >
                <Link to="/doctor">Back to patients</Link>
              </Button>
            </div>
          </section>
          <section className="rounded-[26px] bg-[oklch(0.24_0.04_168)] p-6 text-white">
            <h2 className="text-[17px] font-semibold">What happens next</h2>
            <ol className="mt-5 flex flex-col gap-5">
              {NEXT.map(({ icon: Icon, text }, i) => (
                <li key={text} className="flex gap-3.5">
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-white/10 text-[oklch(0.86_0.1_80)]">
                    <Icon className="size-[18px]" aria-hidden />
                  </span>
                  <span className="text-[14.5px] leading-snug text-white/80">
                    <span className="block text-[12px] font-semibold tracking-[0.12em] text-white/45 uppercase">
                      Step {i + 1}
                    </span>
                    {text}
                  </span>
                </li>
              ))}
            </ol>
          </section>
        </div>
      </div>
    );
  }

  const blocked = unclear.length > 0;
  const needsConsent =
    !consented && !(consent.consent_by && consent.consent_method);
  const ready = !blocked && Boolean(draftId);
  return (
    <div className="flex flex-1 flex-col gap-6">
      <PageHeader
        steps={
          <DischargeSteps
            current={phase === "dictate" ? 0 : blocked || !draftId ? 1 : 2}
          />
        }
      />

      {phase === "dictate" && (
        <div
          role="tablist"
          aria-label="How to start"
          className="flex w-fit gap-1 rounded-full bg-white p-1 shadow-[0_1px_2px_rgb(0_0_0/0.04)]"
        >
          {(
            [
              ["summary", Camera, "Snap the summary"],
              ["phone", Smartphone, "Snap with my phone"],
              ["dictate", Mic, "Dictate"],
            ] as const
          ).map(([value, Icon, label]) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={mode === value}
              onClick={() => setMode(value)}
              className={cn(
                "inline-flex h-10 items-center gap-2 rounded-full px-4 text-[14.5px] font-medium transition-colors",
                mode === value
                  ? "bg-[oklch(0.24_0.04_168)] text-white"
                  : "text-foreground/70 hover:bg-black/[0.04]",
              )}
            >
              <Icon className="size-4" aria-hidden /> {label}
            </button>
          ))}
        </div>
      )}

      {phase === "dictate" && mode === "phone" && <WaitingForPhone />}

      {phase === "dictate" && mode === "summary" && (
        <section className="grid flex-1 overflow-hidden rounded-[26px] bg-white shadow-[0_1px_2px_rgb(0_0_0/0.04)] lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
          <div className="relative order-2 flex flex-col gap-6 overflow-hidden bg-[oklch(0.93_0.03_150)] p-6 sm:p-9 lg:order-1">
            <Shapes />
            <div className="relative">
              <p className="text-[12px] font-semibold tracking-[0.14em] text-primary uppercase">
                The summary is already written
              </p>
              <h2 className="mt-2 font-display text-[30px] leading-[1.1] font-medium tracking-[-0.02em] sm:text-[36px]">
                The last step of the discharge you already do.
              </h2>
            </div>
            <ol
              aria-label="How it works"
              className="relative flex flex-col gap-2"
            >
              {SUMMARY_STEPS.map((item, i) => (
                <li
                  key={item}
                  className="flex items-center gap-3 rounded-2xl bg-white/70 px-3.5 py-2.5 text-[15px] font-medium backdrop-blur"
                >
                  <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-[oklch(0.24_0.04_168)] text-[12.5px] text-white tabular-nums">
                    {i + 1}
                  </span>
                  {item}
                </li>
              ))}
            </ol>
            <figure className="relative mt-auto rounded-2xl bg-[oklch(0.24_0.04_168)] p-4 text-white">
              <figcaption className="text-[12px] font-semibold tracking-[0.12em] text-white/50 uppercase">
                One source of truth
              </figcaption>
              <blockquote className="mt-1.5 font-display text-[18px] leading-snug">
                CareVoice reads the signed summary, then translates it, checks
                understanding and follows up. It never writes a second,
                different version.
              </blockquote>
            </figure>
          </div>
          <div className="order-1 flex flex-col items-center justify-center gap-5 px-5 py-10 text-center sm:px-10 lg:order-2">
            <SummaryCapture
              busy={busy === "extracting"}
              onRead={(body, type) => void onSummary(body, type)}
              onReadPages={(pages) => void onSummaryPages(pages)}
            />
          </div>
        </section>
      )}

      {phase === "dictate" && mode === "dictate" && (
        <section className="grid flex-1 overflow-hidden rounded-[26px] bg-white shadow-[0_1px_2px_rgb(0_0_0/0.04)] lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
          <div className="relative order-2 flex flex-col gap-6 overflow-hidden bg-[oklch(0.93_0.03_150)] p-6 sm:p-9 lg:order-1">
            <Shapes />
            <div className="relative">
              <p className="text-[12px] font-semibold tracking-[0.14em] text-primary uppercase">
                One sentence is enough
              </p>
              <h2 className="mt-2 font-display text-[30px] leading-[1.1] font-medium tracking-[-0.02em] sm:text-[36px]">
                Say it the way you'd tell a nurse.
              </h2>
            </div>
            <ol
              aria-label="What to say"
              className="relative flex flex-col gap-2"
            >
              {SAY.map((item, i) => (
                <li
                  key={item}
                  className="flex items-center gap-3 rounded-2xl bg-white/70 px-3.5 py-2.5 text-[15px] font-medium backdrop-blur"
                >
                  <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-[oklch(0.24_0.04_168)] text-[12.5px] text-white tabular-nums">
                    {i + 1}
                  </span>
                  {item}
                </li>
              ))}
            </ol>
            <figure className="relative mt-auto rounded-2xl bg-[oklch(0.24_0.04_168)] p-4 text-white">
              <figcaption className="text-[12px] font-semibold tracking-[0.12em] text-white/50 uppercase">
                For example
              </figcaption>
              <blockquote className="mt-1.5 font-display text-[18px] leading-snug">
                “{EXAMPLE}”
              </blockquote>
            </figure>
          </div>

          <div className="order-1 flex flex-col items-center justify-center gap-5 px-5 py-10 text-center sm:px-10 lg:order-2">
            {busy === "extracting" ? (
              <p
                role="status"
                className="flex items-center gap-2 py-12 text-lg"
              >
                <Loader2 className="size-5 animate-spin" aria-hidden /> Reading
                your dictation…
              </p>
            ) : (
              <>
                <div>
                  <h2 className="text-[22px] font-semibold tracking-tight">
                    Tap the mic and dictate
                  </h2>
                  <p className="mt-1 text-[15px] text-muted-foreground">
                    English is fine. The patient gets it in their language.
                  </p>
                </div>
                <div className="relative">
                  <span
                    aria-hidden
                    className="absolute inset-[-28px] -z-0 rounded-full bg-[radial-gradient(circle,oklch(0.86_0.1_80/0.45),transparent_70%)]"
                  />
                  <div className="relative">
                    <VoiceInput
                      lang="en"
                      onText={(text) => void onDictated(text)}
                    />
                  </div>
                </div>
                <Button
                  variant="outline"
                  className="rounded-full bg-white"
                  onClick={() => void onDictated(EXAMPLE)}
                >
                  <Sparkles aria-hidden /> Use the example sentence
                </Button>
              </>
            )}
          </div>
        </section>
      )}

      {phase === "review" && card && (
        <div className="grid flex-1 items-start gap-6 xl:grid-cols-[minmax(0,1fr)_26rem]">
          <section className="flex flex-col gap-5 rounded-[26px] bg-white p-4 shadow-[0_1px_2px_rgb(0_0_0/0.04)] sm:p-6">
            {extracted?.matched_patient && (
              <ExistingPatient patient={extracted.matched_patient} />
            )}
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-[20px] font-semibold tracking-tight">
                  Discharge card
                </h2>
                {extracted && fromSummary(extracted) ? (
                  <SummarySource extracted={extracted} />
                ) : (
                  <>
                    <p className="mt-1 text-[13px] font-medium text-muted-foreground">
                      You said
                    </p>
                    <p className="mt-0.5 font-display text-[18px] leading-snug text-foreground/80 italic">
                      “{extracted?.transcript}”
                    </p>
                  </>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {extracted?.needs_review && (
                  <span className="rounded-full bg-red-50 px-3 py-1 text-[12.5px] font-semibold text-red-800 ring-1 ring-red-200">
                    Needs review
                  </span>
                )}
                <Button
                  variant="outline"
                  size="sm"
                  className="rounded-full"
                  onClick={restart}
                >
                  <RotateCcw />{" "}
                  {extracted && fromSummary(extracted)
                    ? "Start again"
                    : "Dictate again"}
                </Button>
              </div>
            </div>
            <PhoneZoom>
              <DischargeCardForm
                card={card}
                unclear={unclear}
                hints={hints}
                templates={templates.data ?? []}
                onChange={onEdit}
                onRemoveExtra={(i) => {
                  const moved = afterRemovingExtra(unclear, hints, i);
                  setUnclear(moved.unclear);
                  setHints(moved.hints);
                }}
              />
            </PhoneZoom>
          </section>

          <aside className="flex flex-col gap-4 xl:sticky xl:top-6">
            <section
              className={cn(
                "flex flex-col gap-4 rounded-[26px] p-5 text-white transition-colors",
                ready
                  ? "bg-[oklch(0.24_0.04_168)]"
                  : "bg-[oklch(0.33_0.03_168)]",
              )}
            >
              <div className="flex items-center gap-3">
                <span className="flex size-10 items-center justify-center rounded-full bg-white/10">
                  <ShieldCheck
                    className="size-5 text-[oklch(0.86_0.1_80)]"
                    aria-hidden
                  />
                </span>
                <div>
                  <p className="text-[16px] font-semibold">Your approval</p>
                  <p className="text-[13px] text-white/60">
                    Nothing reaches the patient before this.
                  </p>
                </div>
              </div>
              <p
                role="status"
                aria-live="polite"
                className="rounded-2xl bg-white/[0.07] px-4 py-3 text-[14px]"
              >
                {busy === "saving" ? (
                  <span className="text-white/70">Saving…</span>
                ) : blocked ? (
                  <span className="font-medium text-[oklch(0.86_0.1_80)]">
                    {unclear.length === 1
                      ? "1 field needs"
                      : `${unclear.length} fields need`}{" "}
                    checking before you can approve.
                  </span>
                ) : draftId && needsConsent ? (
                  <span className="font-medium text-[oklch(0.86_0.1_80)]">
                    Record the patient's consent below, then approve.
                  </span>
                ) : draftId ? (
                  <span className="text-white/80">
                    Ready. Nothing reaches the patient until you approve.
                  </span>
                ) : (
                  <span className="text-white/70">
                    Add a name, template and language to save the draft.
                  </span>
                )}
              </p>
              {(() => {
                const chosen = templates.data?.find(
                  (t) => t.id === card.template_id,
                );
                const lang = card.language;
                return lang && chosen?.unchecked_languages?.includes(lang) ? (
                  <UncheckedNote
                    languages={[lang]}
                    className="bg-amber-50/95"
                  />
                ) : null;
              })()}
              {draftId && !consented && (
                <ConsentStep consent={consent} onChange={setConsent} />
              )}
              <Button
                size="lg"
                onClick={() => void approve()}
                disabled={blocked || !draftId || needsConsent || busy !== null}
                className="h-13 rounded-full bg-[oklch(0.86_0.1_80)] text-[16px] font-semibold text-[oklch(0.24_0.04_168)] hover:bg-[oklch(0.89_0.09_80)] disabled:opacity-40"
              >
                {busy === "approving" ? (
                  <Loader2 className="animate-spin" aria-hidden />
                ) : (
                  <Send aria-hidden />
                )}
                Approve and send
              </Button>
              {draftId && (
                <DeleteDraft
                  dark
                  dischargeId={draftId}
                  name={card.patient_name || "this patient"}
                  className="self-center"
                  onDeleted={() => void navigate("/doctor")}
                />
              )}
            </section>
            <CardPreview
              draftId={draftId}
              card={card}
              beforeLoad={() => debouncedSave.flush()}
            />
          </aside>
          <FloatingMic
            label="Speak a change to the card"
            onText={onSpoken}
            note={micNote}
          />
        </div>
      )}

      {error && (
        <p
          role="alert"
          className="rounded-2xl bg-red-50 px-4 py-3 text-red-900 ring-1 ring-red-200"
        >
          {error}
        </p>
      )}
    </div>
  );
}

/** A patient already on file: said loud and clear, so a second record is never made by mistake. */
function ExistingPatient({
  patient,
}: {
  patient: NonNullable<ExtractResponse["matched_patient"]>;
}) {
  const lang = patient.preferred_language;
  return (
    <div className="flex items-center gap-3.5 rounded-2xl bg-sky-50 p-4 ring-2 ring-sky-300 sm:p-5"
    >
      <span className="flex size-12 shrink-0 items-center justify-center rounded-full bg-sky-600 text-white sm:size-14">
        <UserCheck className="size-6 sm:size-7" aria-hidden />
      </span>
      <div className="min-w-0">
        <p className="text-[18px] leading-tight font-semibold text-sky-950 sm:text-[20px]">
          Patient already exists
        </p>
        <p className="mt-1 text-[14.5px] text-sky-900">
          {patient.name}
          {patient.age ? `, ${patient.age}` : ""}
          {isLang(lang) ? ` · ${LANGUAGES[lang].label}` : ""}. This discharge
          is added to their record; no new patient is made.
        </p>
      </div>
    </div>
  );
}

/** Title, a way back, and where the doctor is in the flow. */
function PageHeader({ steps }: { steps: ReactNode }) {
  return (
    <header className="flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between">
      <div>
        <Link
          to="/doctor"
          className="inline-flex items-center gap-1.5 text-[13.5px] font-medium text-foreground/55 hover:text-foreground"
        >
          <ArrowLeft className="size-4" aria-hidden /> Patients
        </Link>
        <h1 className="mt-1.5 font-display text-[34px] leading-[1.08] font-medium tracking-[-0.02em] sm:text-[46px]">
          New discharge
        </h1>
        <p className="mt-1 text-[16px] text-foreground/60">
          Snap the summary or say one sentence. Check the card. Approve.
        </p>
      </div>
      {steps}
    </header>
  );
}

const fromSummary = (e: ExtractResponse) =>
  Boolean(e.read_via) && e.read_via !== "dictation";

/** Where the card came from: the summary as read, and what staff should check. */
function SummarySource({ extracted }: { extracted: ExtractResponse }) {
  return (
    <div className="mt-1 flex flex-col gap-2">
      <p className="text-[13px] font-medium text-muted-foreground">
        {READ_VIA[extracted.read_via] ?? "Read from the summary"}
      </p>
      {(extracted.notes ?? []).length > 0 && (
        <ul className="flex flex-col gap-1 rounded-2xl bg-sky-50 px-4 py-3 text-[14px] text-sky-950 ring-1 ring-sky-200">
          {(extracted.notes ?? []).map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      )}
      <details className="text-[13.5px]">
        <summary className="cursor-pointer font-medium text-foreground/70">
          Show the text that was read
        </summary>
        <pre className="mt-2 max-h-72 overflow-auto rounded-xl bg-[oklch(0.965_0.004_90)] p-3 font-mono text-[12.5px] whitespace-pre-wrap">
          {extracted.transcript}
        </pre>
      </details>
    </div>
  );
}

/** The landing page's shapes, quietly, in a corner. */
function Shapes() {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0">
      <span className="animate-float absolute -right-16 -bottom-20 size-56 rounded-full bg-[oklch(0.39_0.065_163)] opacity-[0.12]" />
      <span className="animate-float absolute -top-10 -right-6 size-28 rounded-full bg-[oklch(0.86_0.1_80)] opacity-40 [animation-delay:-4s]" />
      <span className="absolute -bottom-6 -left-8 h-24 w-40 rounded-t-full bg-[oklch(0.72_0.1_40)] opacity-20" />
    </div>
  );
}

/** Consent for health data and voice recordings (DPDP Act 2023), asked once per patient. */
function ConsentStep({
  consent,
  onChange,
}: {
  consent: Partial<Consent>;
  onChange: (c: Partial<Consent>) => void;
}) {
  const pill = (on: boolean) =>
    cn(
      "min-h-10 flex-1 rounded-full px-3 text-[14px] font-medium ring-1 transition-colors",
      on
        ? "bg-[oklch(0.86_0.1_80)] text-[oklch(0.24_0.04_168)] ring-transparent"
        : "bg-white/[0.06] text-white ring-white/15 hover:bg-white/10",
    );
  return (
    <div className="flex flex-col gap-3 rounded-2xl bg-white/[0.07] p-4">
      <p className="text-[13px] font-semibold tracking-wide text-[oklch(0.86_0.1_80)] uppercase">
        Consent · first time only
      </p>
      <p className="text-[14.5px] leading-relaxed text-white/90">
        Read this out: “The hospital will send your care instructions to your
        phone. When you speak to the app, your voice and words go to your
        doctor. They are kept only for your care. Do you agree?”
      </p>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-[13px] text-white/70">Who agreed?</legend>
        <div className="flex gap-2">
          <button
            type="button"
            aria-pressed={consent.consent_by === "patient"}
            className={pill(consent.consent_by === "patient")}
            onClick={() => onChange({ ...consent, consent_by: "patient" })}
          >
            Patient
          </button>
          <button
            type="button"
            aria-pressed={consent.consent_by === "carer"}
            className={pill(consent.consent_by === "carer")}
            onClick={() => onChange({ ...consent, consent_by: "carer" })}
          >
            Carer
          </button>
        </div>
      </fieldset>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-[13px] text-white/70">How?</legend>
        <div className="flex gap-2">
          <button
            type="button"
            aria-pressed={consent.consent_method === "spoken"}
            className={pill(consent.consent_method === "spoken")}
            onClick={() => onChange({ ...consent, consent_method: "spoken" })}
          >
            Said yes
          </button>
          <button
            type="button"
            aria-pressed={consent.consent_method === "ticked"}
            className={pill(consent.consent_method === "ticked")}
            onClick={() => onChange({ ...consent, consent_method: "ticked" })}
          >
            Signed or ticked
          </button>
        </div>
      </fieldset>
    </div>
  );
}
