import { Check, Loader2, Undo2, X } from "lucide-react";
import { type FormEvent, useState } from "react";
import { FieldMic } from "@/shared/FieldMic";
import { Button } from "@/shared/ui/button";
import {
  applyEdits,
  type CaseRecordOut,
  type ProposedChange,
  proposeEdit,
} from "./api";

const show = (value: unknown): string => {
  if (value === null || value === undefined || value === "") return "empty";
  if (Array.isArray(value))
    return value.length
      ? value
          .map((v) =>
            typeof v === "object" && v
              ? ((v as { name?: string }).name ?? "item")
              : String(v),
          )
          .join(", ")
      : "none";
  if (typeof value === "object")
    return (
      Object.values(value as object)
        .filter(Boolean)
        .join(", ") || "empty"
    );
  return String(value);
};

const where = (path: string) =>
  path
    .replace(/\[(\d+)\]/g, (_, i: string) => ` ${Number(i) + 1}`)
    .replace(/[._]/g, " ")
    .replace(/^\w/, (c) => c.toUpperCase());

/** Say a change ("add allergy to sulfa"): see it as before/after, then Apply or Undo. */
export function VoiceEdit({
  recordId,
  onSaved,
}: {
  recordId: string;
  onSaved: (out: CaseRecordOut) => void;
}) {
  const [said, setSaid] = useState("");
  const [typed, setTyped] = useState("");
  const [changes, setChanges] = useState<ProposedChange[]>([]);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState<"reading" | "saving" | null>(null);
  const [open, setOpen] = useState(false);

  const propose = async (text: string) => {
    const t = text.trim();
    if (!t) return;
    setOpen(true);
    setSaid(t);
    setBusy("reading");
    setNote(null);
    try {
      const out = await proposeEdit(recordId, t);
      setChanges(out.changes);
      setNote(
        out.not_understood ??
          ((out.dropped ?? []).length
            ? `Left out: ${(out.dropped ?? []).join(", ")} (not in the record).`
            : null),
      );
    } catch (err) {
      setChanges([]);
      setNote(
        err instanceof Error
          ? err.message
          : "That did not work. Type the change instead.",
      );
    } finally {
      setBusy(null);
    }
  };

  const apply = async () => {
    setBusy("saving");
    try {
      onSaved(await applyEdits(recordId, changes));
      setChanges([]);
      setOpen(false);
      setSaid("");
    } catch (err) {
      setNote(err instanceof Error ? err.message : "Not saved. Try again.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="relative flex items-center gap-2">
      <FieldMic
        size="lg"
        text="Say a change"
        label="Say a change to the record"
        parse={(spoken) => spoken.trim() || null}
        onValue={(text) => void propose(text)}
      />
      <Button
        variant="outline"
        className="h-11 rounded-full bg-white"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        Type a change
      </Button>
      {open && (
        <div
          role="dialog"
          aria-label="Proposed changes"
          className="fixed inset-x-3 bottom-24 z-30 flex max-h-[70vh] flex-col gap-3 overflow-y-auto rounded-2xl bg-white p-4 text-left shadow-xl ring-1 ring-black/[0.08] sm:absolute sm:inset-x-auto sm:top-full sm:right-0 sm:bottom-auto sm:mt-2 sm:w-[26rem]"
        >
          <div className="flex items-start justify-between gap-2">
            <p className="text-[14px] text-foreground/70">
              You said:{" "}
              <span className="font-medium text-foreground">“{said}”</span>
            </p>
            <Button
              variant="ghost"
              size="sm"
              aria-label="Close"
              onClick={() => setOpen(false)}
            >
              <X className="size-4" />
            </Button>
          </div>
          {busy === "reading" && (
            <Loader2
              className="size-5 animate-spin text-foreground/50"
              aria-label="Reading what you said"
            />
          )}
          {changes.length > 0 && (
            <ul className="flex flex-col gap-2">
              {changes.map((c, i) => (
                <li
                  key={`${c.path}-${i}`}
                  className="rounded-xl bg-[oklch(0.97_0.01_150)] p-3 text-[14px]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold">{where(c.path)}</span>
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={`Undo ${where(c.path)}`}
                      onClick={() =>
                        setChanges((all) => all.filter((_, j) => j !== i))
                      }
                    >
                      <Undo2 className="size-4" /> Undo
                    </Button>
                  </div>
                  <p className="text-foreground/55 line-through">
                    {show(c.before)}
                  </p>
                  <p className="font-medium text-emerald-800">
                    {show(c.after)}
                  </p>
                </li>
              ))}
            </ul>
          )}
          {note && (
            <p className="rounded-xl bg-amber-50 p-2.5 text-[13.5px] text-amber-950">
              {note}
            </p>
          )}
          {changes.length > 0 && (
            <Button
              className="h-11 rounded-full"
              disabled={busy !== null}
              onClick={() => void apply()}
            >
              {busy === "saving" ? (
                <Loader2 className="animate-spin" />
              ) : (
                <Check />
              )}{" "}
              Apply{" "}
              {changes.length === 1 ? "change" : `${changes.length} changes`}
            </Button>
          )}
          <form
            className="flex gap-2"
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              void propose(typed);
              setTyped("");
            }}
          >
            <input
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              placeholder="Or type it: add allergy to sulfa"
              aria-label="Type a change"
              className="min-h-10 flex-1 rounded-xl border border-black/[0.1] px-3 text-[14px]"
            />
            <Button
              type="submit"
              variant="outline"
              className="h-10 rounded-xl"
              disabled={!typed.trim()}
            >
              Check
            </Button>
          </form>
        </div>
      )}
    </div>
  );
}
