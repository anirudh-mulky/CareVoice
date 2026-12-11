import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Loader2, Lock, MessageSquareReply, Send, ShieldCheck } from "lucide-react";
import { useRef, useState } from "react";
import { ApiError, type ReplyPreview, type ReportActions } from "@/shared/api/client";
import { isDoctor, useMe } from "@/shared/auth";
import { useDebouncedCallback } from "@/shared/hooks/useDebouncedCallback";
import { LANGUAGES, isLang } from "@/shared/languages";
import { Badge } from "@/shared/ui/badge";
import { cn } from "@/shared/lib/utils";
import { Button } from "@/shared/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/shared/ui/card";
import { WithMic } from "@/shared/FieldMic";
import { type AlertAction, alertHandled, approveRemedy, closeEpisode, getActions, previewReply, sendReply } from "./api";

const KIND_LABEL: Record<string, string> = {
  safety: "Automatic safety message",
  remedy: "Remedy from your template",
  doctor_reply: "Your reply",
};

const newKey = () => globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;
const errorText = (err: unknown) => (err instanceof ApiError ? err.message : "Something went wrong. Try again.");

function RemedyPicker({ data, onDone }: { data: ReportActions; onDone: () => void }) {
  const [chosen, setChosen] = useState<string[]>(() => data.remedy_options.filter((o) => o.suggested).map((o) => o.minor_id));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const toggle = (id: string) => setChosen((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]));

  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      await approveRemedy(data.report_id, chosen);
      onDone();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="rounded-[22px] border-0 bg-white py-5 shadow-[0_1px_2px_rgb(0_0_0/0.04)] ring-0">
      <CardHeader>
        <CardTitle className="text-[18px]">Remedy from your template</CardTitle>
        <p className="text-[15px] text-foreground/75">
          Only your template's own remedies can be sent. The patient gets the verified translation shown below.
        </p>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <fieldset className="flex flex-col gap-3">
          <legend className="sr-only">Remedies to send</legend>
          {data.remedy_options.map((o) => (
            <label
              key={o.minor_id}
              className="flex cursor-pointer gap-3 rounded-2xl bg-[oklch(0.965_0.004_90)] p-4 ring-1 ring-transparent has-[:checked]:bg-primary/5 has-[:checked]:ring-primary"
            >
              <input
                type="checkbox"
                className="mt-1 size-4"
                checked={chosen.includes(o.minor_id)}
                onChange={() => toggle(o.minor_id)}
              />
              <span className="flex flex-col gap-1">
                <span className="font-medium">
                  {o.symptom_en} {o.suggested && <Badge variant="secondary">Matched</Badge>}
                </span>
                <span>{o.remedy_en}</span>
                <span className="text-[14.5px] text-foreground/75" lang={data.language}>
                  Patient gets: {o.remedy_native}
                </span>
                {!o.translated && <span className="text-sm text-amber-800">No verified translation: sent in English</span>}
              </span>
            </label>
          ))}
        </fieldset>
        <Button size="lg" className="w-fit rounded-full px-6" disabled={busy || chosen.length === 0} onClick={() => void send()}>
          {busy ? <Loader2 className="animate-spin" aria-hidden /> : <Send aria-hidden />} Approve and send remedy
        </Button>
        {error && (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        )}
      </CardContent>
    </Card>
  );
}

function ReplyBox({ data, onDone }: { data: ReportActions; onDone: () => void }) {
  const [text, setText] = useState("");
  const [preview, setPreview] = useState<ReplyPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const key = useRef(newKey());
  const language = isLang(data.language) ? LANGUAGES[data.language].label : data.language;

  const loadPreview = useDebouncedCallback(async (value: string) => {
    setPreview(value.trim() ? await previewReply(data.report_id, value).catch(() => null) : null);
  }, 400);

  const change = (value: string) => {
    setText(value);
    key.current = newKey();
    loadPreview.call(value);
  };

  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      await sendReply(data.report_id, text, key.current);
      setText("");
      setPreview(null);
      key.current = newKey();
      onDone();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="rounded-[22px] border-0 bg-white py-5 shadow-[0_1px_2px_rgb(0_0_0/0.04)] ring-0">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-[18px]">
          <MessageSquareReply className="size-5" aria-hidden /> Reply to the patient
        </CardTitle>
        <p className="text-[15px] text-foreground/75">
          Type, or tap the mic and speak, in English. The patient gets it in {language}.
        </p>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Quick replies">
          {data.quick_replies.map((q) => (
            <Button
              key={q.id}
              variant="outline"
              size="sm"
              className="h-auto min-h-9 rounded-full bg-[oklch(0.965_0.004_90)] px-3.5 py-1.5 text-left text-[14px] font-medium whitespace-normal text-foreground ring-0 border-transparent hover:bg-[oklch(0.94_0.006_90)]"
              onClick={() => change(q.text_en)}
            >
              {q.text_en}
            </Button>
          ))}
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="doctor-reply" className="text-[15px] font-semibold">
            Your reply
          </label>
          <WithMic
            className="flex-wrap items-start gap-3 [&>:first-child]:basis-56"
            size="lg"
            label="Speak your reply"
            // A reply is a sentence: keep its full stop.
            parse={(spoken) => spoken.trim() || null}
            onValue={change}
          >
            <textarea
              id="doctor-reply"
              value={text}
              onChange={(e) => change(e.target.value)}
              rows={3}
              className="rounded-2xl border border-transparent bg-[oklch(0.965_0.004_90)] px-4 py-3 text-[16px] outline-none focus-visible:border-primary/40 focus-visible:bg-white focus-visible:ring-[3px] focus-visible:ring-ring/20"
            />
          </WithMic>
        </div>
        {preview && (
          <div
            aria-live="polite"
            className={preview.translated ? "rounded-lg bg-secondary p-3" : "rounded-lg bg-amber-50 p-3 text-amber-900"}
          >
            {preview.translated ? (
              <>
                <span className="block text-[14px] font-semibold text-foreground/75">Patient gets ({language})</span>
                <span lang={preview.language}>{preview.text_native}</span>
              </>
            ) : (
              <>
                No translation available in demo mode for this text: the patient will get it in English. Quick replies are
                translated.
              </>
            )}
          </div>
        )}
        <Button size="lg" className="w-fit rounded-full px-6" disabled={busy || !text.trim()} onClick={() => void send()}>
          {busy ? <Loader2 className="animate-spin" aria-hidden /> : <Send aria-hidden />} Send reply
        </Button>
        {error && (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        )}
      </CardContent>
    </Card>
  );
}

/** What the doctor can do with a confirmed report: handle the alert, send a remedy, reply, close. */
const ALERT_ACTIONS: { value: AlertAction; label: string }[] = [
  { value: "called_patient", label: "Called the patient" },
  { value: "called_carer", label: "Called the carer" },
  { value: "asked_to_come_in", label: "Asked them to come in" },
  { value: "sent_to_emergency", label: "Sent to emergency" },
  { value: "no_action_needed", label: "No action needed" },
];

/** Marking an alert handled records what the doctor did, for the hospital's audit trail. */
function HandleAlert({ onHandle }: { onHandle: (action: AlertAction, note: string) => Promise<void> }) {
  const [action, setAction] = useState<AlertAction | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <div className="flex flex-col gap-4 rounded-[22px] bg-red-50 p-5 ring-1 ring-red-200">
      <p className="text-[15.5px] text-red-950">
        The patient was told to come to the hospital today. When you have dealt with it, say what you did and mark the
        alert handled.
      </p>
      <fieldset>
        <legend className="mb-2 text-[13.5px] font-semibold text-red-950">What did you do?</legend>
        <div className="flex flex-wrap gap-2">
          {ALERT_ACTIONS.map((a) => (
            <button
              key={a.value}
              type="button"
              aria-pressed={action === a.value}
              onClick={() => setAction(a.value)}
              className={cn(
                "min-h-10 rounded-full px-4 text-[14px] font-medium ring-1 transition-colors",
                action === a.value ? "bg-red-700 text-white ring-red-700" : "bg-white text-red-950 ring-red-200 hover:bg-red-100",
              )}
            >
              {a.label}
            </button>
          ))}
        </div>
      </fieldset>
      <label className="flex flex-col gap-1.5 text-[13.5px] font-semibold text-red-950">
        Note (optional)
        <input
          value={note}
          maxLength={500}
          onChange={(e) => setNote(e.target.value)}
          placeholder="For example: coming in at 4 pm with his daughter"
          className="h-11 rounded-xl bg-white px-3.5 text-[15px] font-normal text-foreground ring-1 ring-red-200 outline-none focus:ring-2 focus:ring-red-400"
        />
      </label>
      <Button
        variant="destructive"
        className="self-start rounded-full px-5"
        disabled={!action || busy}
        onClick={() => {
          if (!action) return;
          setBusy(true);
          void onHandle(action, note).finally(() => setBusy(false));
        }}
      >
        <ShieldCheck aria-hidden /> Mark alert handled
      </Button>
    </div>
  );
}

export function ReportActionsPanel({ reportId }: { reportId: string }) {
  const queryClient = useQueryClient();
  // Nurses handle alerts; remedies, replies and closing care stay with doctors.
  const doctor = isDoctor(useMe().data);
  const actions = useQuery({ queryKey: ["report-actions", reportId], queryFn: () => getActions(reportId) });
  const [confirmClose, setConfirmClose] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = () => {
    for (const key of [["report-actions", reportId], ["report", reportId], ["reports"], ["discharges"]]) {
      void queryClient.invalidateQueries({ queryKey: key });
    }
  };
  const run = async (work: () => Promise<unknown>) => {
    setError(null);
    try {
      await work();
      refresh();
    } catch (err) {
      setError(errorText(err));
    }
  };

  if (!actions.data) return null;
  const data = actions.data;
  const closed = data.discharge_status === "closed";

  return (
    <div className="flex flex-col gap-5">
      {data.can_handle_alert && (
        <HandleAlert onHandle={(action, note) => run(() => alertHandled(data.discharge_id, action, note))} />
      )}

      {doctor && data.can_send_remedy && <RemedyPicker data={data} onDone={refresh} />}
      {doctor && data.report_type === "alert" && !closed && (
        <p className="px-1 text-[14.5px] text-foreground/75">
          Remedies are not offered for alerts: please call the patient. You can still send a reply.
        </p>
      )}
      {doctor && !closed && <ReplyBox data={data} onDone={refresh} />}
      {!doctor && !closed && (
        <p className="rounded-2xl bg-sky-50 px-4 py-3 text-[14.5px] text-sky-950 ring-1 ring-sky-200">
          A doctor approves remedies and replies to the patient. If this is an alert, call the patient and mark it handled.
        </p>
      )}

      {data.sent.length > 0 && (
        <Card className="rounded-[22px] border-0 bg-white py-5 shadow-[0_1px_2px_rgb(0_0_0/0.04)] ring-0">
          <CardHeader>
            <CardTitle className="text-[18px]">Sent to the patient since this report</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="flex flex-col gap-3" aria-label="Sent to the patient">
              {data.sent.map((m) => (
                <li key={m.id} className="flex gap-3">
                  <CheckCircle2 className="mt-1 size-5 shrink-0 text-emerald-600" aria-hidden />
                  <div>
                    <p className="text-[14px] font-semibold text-foreground/75">{KIND_LABEL[m.kind] ?? m.kind}</p>
                    <p lang={m.language}>{m.text_native}</p>
                    {m.text_en && m.text_en !== m.text_native && <p className="text-[14.5px] text-foreground/75">{m.text_en}</p>}
                  </div>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

      <div className="flex flex-wrap items-center gap-3 border-t border-black/[0.08] pt-5">
        {closed ? (
          <p className="flex items-center gap-2 text-muted-foreground">
            <Lock className="size-4" aria-hidden /> This care episode is closed. The patient's links no longer work.
          </p>
        ) : confirmClose ? (
          <>
            <p>Close this care episode? The patient and carer links will stop working.</p>
            <Button variant="destructive" onClick={() => void run(() => closeEpisode(data.discharge_id))}>
              Yes, close it
            </Button>
            <Button variant="ghost" onClick={() => setConfirmClose(false)}>
              Cancel
            </Button>
          </>
        ) : doctor ? (
          <Button variant="outline" className="rounded-full bg-white" onClick={() => setConfirmClose(true)}>
            <Lock aria-hidden /> Close care episode
          </Button>
        ) : null}
      </div>
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
