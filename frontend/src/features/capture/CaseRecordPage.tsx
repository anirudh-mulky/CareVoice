import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowLeft,
  ChevronDown,
  FileImage,
  Loader2,
  Plus,
  Send,
  Trash2,
  X,
} from "lucide-react";
import { type ReactNode, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { dischargeTemplates } from "@/features/discharge/api";
import { ApiError } from "@/shared/api/client";
import { LANGUAGES } from "@/shared/languages";
import { FloatingMic } from "@/shared/FloatingMic";
import { showField, useMicNote } from "@/shared/micNote";
import { PhoneZoom } from "@/shared/PhoneZoom";
import { cn } from "@/shared/lib/utils";
import { Button } from "@/shared/ui/button";
import {
  applyEdits,
  type CaseRecordOut,
  deletePhotos,
  getRecord,
  type Page,
  pageUrl,
  patchRecord,
  proposeEdit,
  type RecordField,
  type RecordSection,
  recordLayout,
  sourceOf,
  toDischarge,
  valueAt,
} from "./api";
import { show, where } from "./changeText";
import { VoiceEdit } from "./VoiceEdit";

type Column = NonNullable<RecordField["columns"]>[number];
type Spec = Pick<RecordField, "path" | "label" | "kind" | "options">;

const recordKey = (id: string) => ["case-record", id] as const;

const pretty = (option: string) =>
  option ? option[0]!.toUpperCase() + option.slice(1).replace(/_/g, " ") : "";

function fieldsOf(err: unknown): string[] {
  if (
    err instanceof ApiError &&
    err.details &&
    typeof err.details === "object" &&
    "fields" in err.details
  ) {
    const f = (err.details as { fields: unknown }).fields;
    return Array.isArray(f) ? f.map(String) : [];
  }
  return [];
}

/** The case record read from the pages: Patient fields first, every field editable. */
export function CaseRecordPage() {
  const { recordId = "" } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const layout = useQuery({
    queryKey: ["case-record-layout"],
    queryFn: recordLayout,
    staleTime: Infinity,
  });
  const record = useQuery({
    queryKey: recordKey(recordId),
    queryFn: () => getRecord(recordId),
  });
  const templates = useQuery({
    queryKey: ["discharge-templates"],
    queryFn: dischargeTemplates,
  });
  const [page, setPage] = useState<Page | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [blocking, setBlocking] = useState<string[]>([]);

  const save = useMutation({
    mutationFn: (changes: Record<string, unknown>) =>
      patchRecord(recordId, changes),
    onSuccess: (out) => {
      queryClient.setQueryData(recordKey(recordId), out);
      setError(null);
    },
    onError: (err) =>
      setError(
        err instanceof Error ? err.message : "That change was not saved.",
      ),
  });

  const handOff = useMutation({
    mutationFn: () => toDischarge(recordId),
    onSuccess: (out) =>
      navigate(`/doctor/discharge/new?draft=${out.discharge.id}`, {
        state: { handoff: out },
      }),
    onError: (err) => {
      setBlocking(fieldsOf(err));
      setError(
        err instanceof Error ? err.message : "Could not make the care card.",
      );
    },
  });

  // The floating mic: each sentence is read against the record and applied straight away, with
  // an Undo. One sentence at a time, so a later one sees the earlier change.
  const [micNote, setMicNote] = useMicNote(10000);
  const spoken = useRef<Promise<void>>(Promise.resolve());
  const onSpoken = (text: string) => {
    spoken.current = spoken.current.then(() => applySpoken(text));
  };
  const applySpoken = async (text: string) => {
    const before = queryClient.getQueryData<CaseRecordOut>(recordKey(recordId));
    if (!before) return;
    setMicNote({ tone: "busy", text: `Changing: “${text}”` });
    try {
      const proposed = await proposeEdit(recordId, text);
      if (proposed.changes.length === 0) {
        setMicNote({
          tone: "warn",
          text: `“${text}”: ${proposed.not_understood ?? "nothing in that matched the record."}`,
        });
        return;
      }
      const out = await applyEdits(recordId, proposed.changes);
      queryClient.setQueryData(recordKey(recordId), out);
      setError(null);
      // Undo puts back each whole field that changed (a whole medicine list, say).
      const fields = [
        ...new Set(proposed.changes.map((c) => c.path.replace(/\[\d+\].*$/, ""))),
      ];
      setMicNote({
        tone: "ok",
        text: (
          <ul className="flex flex-col gap-1">
            {proposed.changes.map((c, i) => (
              <li key={`${c.path}-${i}`}>
                <span className="font-semibold">{where(c.path)}:</span>{" "}
                {show(c.after)}
              </li>
            ))}
            {(proposed.dropped ?? []).length > 0 && (
              <li className="text-amber-900">
                Left out: {(proposed.dropped ?? []).join(", ")}
              </li>
            )}
          </ul>
        ),
        action: {
          label: "Undo",
          run: () => {
            save.mutate(
              Object.fromEntries(
                fields.map((f) => [f, valueAt(before.record, f) ?? null]),
              ),
            );
            setMicNote(null);
          },
        },
      });
      requestAnimationFrame(() => showField(`f-${fields[0]}`));
    } catch (err) {
      setMicNote({
        tone: "warn",
        text: err instanceof Error ? err.message : "That did not work. Type the change instead.",
      });
    }
  };

  const removePhotos = useMutation({
    mutationFn: async () => {
      const rec = record.data;
      if (rec) await deletePhotos(rec.upload_id);
    },
    onSuccess: () =>
      void queryClient.invalidateQueries({ queryKey: recordKey(recordId) }),
    onError: (err) =>
      setError(
        err instanceof Error ? err.message : "Could not delete the photos.",
      ),
  });

  if (record.isError) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
        <p className="text-[16px]">This case record was not found.</p>
        <Link
          to="/doctor"
          className="text-[14.5px] font-medium text-primary underline"
        >
          Back to patients
        </Link>
      </div>
    );
  }
  const rec = record.data;
  if (!rec || !layout.data) {
    return (
      <div className="flex flex-1 items-center justify-center p-8">
        <Loader2
          className="size-8 animate-spin text-foreground/50"
          aria-label="Loading"
        />
      </div>
    );
  }

  const closed = rec.status === "approved" || Boolean(rec.discharge_id);
  const options: Record<string, string[]> = {
    preferred_language: Object.keys(LANGUAGES),
    template_name: (templates.data ?? []).map((t) => t.name),
  };
  const flagged = new Set([
    ...rec.unclear_fields,
    ...rec.required_missing,
    ...Object.keys(rec.hints),
    ...blocking,
  ]);
  const name = (rec.record.patient_name as string | null) ?? "Unnamed patient";
  const toFill = [...new Set([...rec.required_missing, ...blocking])].filter(
    (p) => p !== "allergies",
  );

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-5 pb-28">
      <header className="flex flex-col gap-3">
        <Link
          to="/doctor"
          className="inline-flex w-fit items-center gap-1.5 text-[13.5px] font-medium text-foreground/55 hover:text-foreground"
        >
          <ArrowLeft className="size-4" aria-hidden /> Patients
        </Link>
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <p className="text-[12px] font-semibold tracking-[0.14em] text-primary uppercase">
              Case record
            </p>
            <h1 className="mt-1 font-display text-[32px] leading-[1.1] font-medium tracking-[-0.02em] sm:text-[40px]">
              {name}
            </h1>
            <p className="mt-1 text-[14px] text-foreground/60">
              Read from {rec.pages.length}{" "}
              {rec.pages.length === 1 ? "page" : "pages"}. Check the yellow
              fields against the photos; anything you change is marked as typed.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {!closed && (
              <VoiceEdit
                recordId={recordId}
                onSaved={(out) =>
                  queryClient.setQueryData(recordKey(recordId), out)
                }
              />
            )}
            {rec.pages.some((p) => p.has_file) && (
              <Button
                variant="outline"
                className="h-11 rounded-full bg-white"
                disabled={removePhotos.isPending}
                onClick={() => {
                  if (
                    window.confirm(
                      "Delete every photo of this record now? What was read from them stays.",
                    )
                  )
                    removePhotos.mutate();
                }}
              >
                <Trash2 /> Delete photos now
              </Button>
            )}
          </div>
        </div>
      </header>

      {closed && (
        <p
          role="status"
          className="rounded-2xl bg-emerald-50 p-4 text-[14.5px] text-emerald-900"
        >
          {rec.status === "approved"
            ? "This record became an approved care card. It can no longer be changed."
            : "The care card was made from this record. Make further changes on the card."}{" "}
          {rec.discharge_id && (
            <Link
              className="font-medium underline"
              to={`/doctor/discharge/new?draft=${rec.discharge_id}`}
            >
              Open the card
            </Link>
          )}
        </p>
      )}
      {rec.photos_deleted_at && (
        <p className="rounded-2xl bg-white p-3 text-[13.5px] text-foreground/65">
          The photos were deleted on{" "}
          {new Date(rec.photos_deleted_at).toLocaleDateString()}. What was read
          from them stays.
        </p>
      )}
      {error && (
        <p
          role="alert"
          className="rounded-2xl bg-red-50 p-3 text-[14.5px] text-red-800"
        >
          {error}
        </p>
      )}
      {!closed && toFill.length > 0 && (
        <p className="flex items-start gap-2 rounded-2xl bg-amber-50 p-3 text-[14.5px] text-amber-950">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
          {toFill.length} {toFill.length === 1 ? "field needs" : "fields need"}{" "}
          filling before the care card can be made.
        </p>
      )}

      <PhoneZoom>
        <div className="flex flex-col gap-3">
          {layout.data.map((section, i) => (
            <SectionView
              key={`${section.audience}-${section.title}`}
              section={section}
              firstStaff={
                section.audience === "staff" &&
                layout.data[i - 1]?.audience === "patient"
              }
              rec={rec}
              options={options}
              flagged={flagged}
              readOnly={closed}
              onSave={(changes) => save.mutate(changes)}
              onPage={(n) => setPage(rec.pages.find((p) => p.n === n) ?? null)}
            />
          ))}
        </div>
      </PhoneZoom>

      {!closed && (
        <div className="fixed inset-x-0 bottom-0 z-20 border-t border-black/[0.06] bg-white/95 p-3 backdrop-blur lg:left-auto lg:w-[calc(100%-17rem)]">
          <div className="mx-auto flex max-w-5xl items-center justify-between gap-3">
            <p className="hidden text-[13.5px] text-foreground/60 sm:block">
              Only the Patient fields go on the card. You check and approve it
              next.
            </p>
            <Button
              size="lg"
              className="h-12 w-full rounded-full px-6 sm:w-auto"
              disabled={handOff.isPending || save.isPending}
              onClick={() => handOff.mutate()}
            >
              {handOff.isPending ? (
                <Loader2 className="animate-spin" />
              ) : (
                <Send />
              )}{" "}
              Make the care card
            </Button>
          </div>
        </div>
      )}

      {!closed && (
        <FloatingMic
          label="Speak a change to the record"
          example="“age 70”, “add allergy to sulfa”"
          onText={onSpoken}
          note={micNote}
        />
      )}

      {page && (
        <PagePanel
          uploadId={rec.upload_id}
          page={page}
          onClose={() => setPage(null)}
        />
      )}
    </div>
  );
}

function SectionView({
  section,
  firstStaff,
  rec,
  options,
  flagged,
  readOnly,
  onSave,
  onPage,
}: {
  section: RecordSection;
  firstStaff: boolean;
  rec: CaseRecordOut;
  options: Record<string, string[]>;
  flagged: Set<string>;
  readOnly: boolean;
  onSave: (changes: Record<string, unknown>) => void;
  onPage: (n: number) => void;
}) {
  const patient = section.audience === "patient";
  const yellow = section.fields.filter((f) =>
    [...flagged].some(
      (p) =>
        p === f.path ||
        p.startsWith(`${f.path}[`) ||
        p.startsWith(`${f.path}.`),
    ),
  ).length;
  return (
    <>
      {firstStaff && (
        <h2 className="mt-4 text-[12px] font-semibold tracking-[0.14em] text-foreground/50 uppercase">
          Staff only: kept in the record, never sent to the patient
        </h2>
      )}
      <details
        open={patient || yellow > 0}
        className="group rounded-[22px] bg-white shadow-[0_1px_2px_rgb(0_0_0/0.04)]"
      >
        <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 px-5 py-3 [&::-webkit-details-marker]:hidden">
          <span className="flex-1 text-[16.5px] font-semibold">
            {section.title}
          </span>
          {patient && (
            <span className="rounded-full bg-[oklch(0.93_0.03_150)] px-2.5 py-0.5 text-[12px] font-semibold text-primary">
              On the card
            </span>
          )}
          {yellow > 0 && (
            <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[12px] font-semibold text-amber-900">
              {yellow} to check
            </span>
          )}
          <ChevronDown
            className="size-5 text-foreground/40 transition-transform group-open:rotate-180"
            aria-hidden
          />
        </summary>
        <div className="grid gap-x-5 gap-y-4 border-t border-black/[0.05] px-5 py-4 md:grid-cols-2">
          {section.fields.map((field) => (
            <FieldView
              key={field.path}
              field={{
                ...field,
                kind: options[field.path] ? "choice" : field.kind,
                options: options[field.path] ?? field.options,
              }}
              columns={field.columns ?? []}
              rec={rec}
              flagged={flagged}
              readOnly={readOnly}
              onSave={onSave}
              onPage={onPage}
            />
          ))}
        </div>
      </details>
    </>
  );
}

function Source({
  value,
  onPage,
}: {
  value: number | string | null;
  onPage: (n: number) => void;
}) {
  if (value === null) return null;
  if (typeof value === "number")
    return (
      <button
        type="button"
        onClick={() => onPage(value)}
        className="inline-flex items-center gap-1 rounded-full bg-[oklch(0.95_0.02_150)] px-2 py-0.5 text-[11.5px] font-semibold text-primary hover:bg-[oklch(0.9_0.04_150)]"
        aria-label={`Show page ${value}`}
      >
        <FileImage className="size-3" aria-hidden /> page {value}
      </button>
    );
  return (
    <span className="rounded-full bg-black/[0.05] px-2 py-0.5 text-[11.5px] text-foreground/60">
      {value}
    </span>
  );
}

function FieldView({
  field,
  columns,
  rec,
  flagged,
  readOnly,
  onSave,
  onPage,
}: {
  field: Spec;
  columns: Column[];
  rec: CaseRecordOut;
  flagged: Set<string>;
  readOnly: boolean;
  onSave: (changes: Record<string, unknown>) => void;
  onPage: (n: number) => void;
}) {
  const value = valueAt(rec.record, field.path);
  const isFlagged = flagged.has(field.path);
  const hint = rec.hints[field.path];
  const wide =
    field.kind === "table" ||
    field.kind === "longtext" ||
    field.kind === "list";
  const id = `f-${field.path}`;
  return (
    <div
      data-field
      className={cn("flex min-w-0 flex-col gap-1.5", wide && "md:col-span-2")}
    >
      <div className="flex flex-wrap items-center gap-2">
        <label
          htmlFor={id}
          className="text-[13px] font-medium text-foreground/70"
        >
          {field.label}
        </label>
        <Source value={sourceOf(rec.provenance, field.path)} onPage={onPage} />
      </div>
      {field.kind === "table" ? (
        <TableView
          id={id}
          field={field}
          columns={columns}
          rows={(value as Record<string, unknown>[] | undefined) ?? []}
          rec={rec}
          flagged={flagged}
          readOnly={readOnly}
          onSave={onSave}
          onPage={onPage}
        />
      ) : field.path === "allergies" ? (
        <Allergies
          id={id}
          value={value as string[] | null}
          flagged={isFlagged}
          readOnly={readOnly}
          onSave={onSave}
        />
      ) : (
        <Editor
          id={id}
          spec={field}
          value={value}
          flagged={isFlagged}
          readOnly={readOnly}
          onSave={(v) => onSave({ [field.path]: v })}
        />
      )}
      {hint && (
        <p className="text-[12.5px] leading-snug text-amber-900">{hint}</p>
      )}
    </div>
  );
}

const inputClass = (flagged: boolean) =>
  cn(
    "field-input min-h-11 w-full rounded-xl border bg-white px-3 py-2 text-[15px] outline-none focus:ring-2 focus:ring-primary/30 disabled:bg-black/[0.02] disabled:text-foreground/70",
    flagged ? "border-amber-400 bg-amber-50" : "border-black/[0.1]",
  );

/** One editor per kind. It saves when the field loses focus (or a choice changes). */
function Editor({
  id,
  spec,
  value,
  flagged,
  readOnly,
  onSave,
  compact,
}: {
  id?: string;
  spec: Pick<Spec, "kind" | "options" | "label">;
  value: unknown;
  flagged: boolean;
  readOnly: boolean;
  onSave: (value: unknown) => void;
  compact?: boolean;
}) {
  const text = value === null || value === undefined ? "" : String(value);
  const key = `${spec.label}:${JSON.stringify(value)}`; // fresh input after the server answers
  const commit = (raw: string) => {
    const t = raw.trim();
    let next: unknown = t === "" ? null : t;
    if (spec.kind === "number" && t !== "") next = Number(t);
    if (spec.kind === "datetime" && t !== "")
      next = t.length === 16 ? `${t}:00` : t;
    if (spec.kind === "list")
      next = raw
        .split("\n")
        .map((x) => x.trim())
        .filter(Boolean);
    if (
      JSON.stringify(next) !==
      JSON.stringify(spec.kind === "list" ? (value ?? []) : (value ?? null))
    )
      onSave(next);
  };
  const cls = cn(inputClass(flagged), compact && "min-h-10 px-2 text-[14px]");
  switch (spec.kind) {
    case "choice":
      return (
        <select
          id={id}
          key={key}
          aria-label={compact ? spec.label : undefined}
          defaultValue={text}
          disabled={readOnly}
          className={cls}
          onChange={(e) => commit(e.target.value)}
        >
          <option value="">Not recorded</option>
          {(spec.options ?? []).map((o) => (
            <option key={o} value={o}>
              {LANGUAGES[o as keyof typeof LANGUAGES]?.name ?? pretty(o)}
            </option>
          ))}
        </select>
      );
    case "bool":
      return (
        <select
          id={id}
          key={key}
          aria-label={compact ? spec.label : undefined}
          defaultValue={
            value === null || value === undefined ? "" : String(value)
          }
          disabled={readOnly}
          className={cls}
          onChange={(e) =>
            onSave(e.target.value === "" ? null : e.target.value === "true")
          }
        >
          <option value="">Not recorded</option>
          <option value="true">Yes</option>
          <option value="false">No</option>
        </select>
      );
    case "longtext":
    case "list":
      return (
        <textarea
          id={id}
          key={key}
          aria-label={compact ? spec.label : undefined}
          rows={
            spec.kind === "list"
              ? Math.max(2, ((value as unknown[]) ?? []).length + 1)
              : 3
          }
          defaultValue={
            spec.kind === "list"
              ? ((value as string[] | null) ?? []).join("\n")
              : text
          }
          placeholder={spec.kind === "list" ? "One per line" : undefined}
          disabled={readOnly}
          className={cls}
          onBlur={(e) => commit(e.target.value)}
        />
      );
    default:
      return (
        <input
          id={id}
          key={key}
          aria-label={compact ? spec.label : undefined}
          type={
            spec.kind === "number"
              ? "number"
              : spec.kind === "date"
                ? "date"
                : spec.kind === "datetime"
                  ? "datetime-local"
                  : "text"
          }
          inputMode={spec.kind === "number" ? "decimal" : undefined}
          defaultValue={
            spec.kind === "datetime"
              ? text.slice(0, 16)
              : spec.kind === "date"
                ? text.slice(0, 10)
                : text
          }
          disabled={readOnly}
          className={cls}
          onBlur={(e) => commit(e.target.value)}
        />
      );
  }
}

function Allergies({
  id,
  value,
  flagged,
  readOnly,
  onSave,
}: {
  id: string;
  value: string[] | null;
  flagged: boolean;
  readOnly: boolean;
  onSave: (changes: Record<string, unknown>) => void;
}) {
  return (
    <div className="flex flex-col gap-2">
      <Editor
        id={id}
        spec={{ kind: "list", label: "Allergies" }}
        value={value ?? []}
        flagged={flagged}
        readOnly={readOnly}
        onSave={(v) => onSave({ allergies: v })}
      />
      <p className="text-[12.5px] text-foreground/60">
        {value === null
          ? "Not recorded yet."
          : value.length === 0
            ? "No known allergies."
            : `${value.length} recorded.`}
        {!readOnly && value === null && (
          <button
            type="button"
            className="ml-2 font-medium text-primary underline"
            onClick={() => onSave({ allergies: [] })}
          >
            The patient has none
          </button>
        )}
      </p>
    </div>
  );
}

function TableView({
  id,
  field,
  columns,
  rows,
  rec,
  flagged,
  readOnly,
  onSave,
  onPage,
}: {
  id: string;
  field: Spec;
  columns: Column[];
  rows: Record<string, unknown>[];
  rec: CaseRecordOut;
  flagged: Set<string>;
  readOnly: boolean;
  onSave: (changes: Record<string, unknown>) => void;
  onPage: (n: number) => void;
}) {
  return (
    <div id={id} className="flex flex-col gap-2">
      {rows.length === 0 && (
        <p className="text-[13.5px] text-foreground/55">None on the pages.</p>
      )}
      {rows.map((row, i) => {
        const at = `${field.path}[${i}]`;
        const rowFlag =
          flagged.has(at) || [...flagged].some((p) => p.startsWith(`${at}.`));
        return (
          <div
            key={i}
            className={cn(
              "rounded-2xl border p-3",
              rowFlag
                ? "border-amber-300 bg-amber-50/50"
                : "border-black/[0.07]",
            )}
          >
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="flex items-center gap-2 text-[13px] font-semibold text-foreground/70">
                {String(row[columns[0]?.path ?? ""] ?? "") ||
                  `${field.label} ${i + 1}`}
                <Source value={sourceOf(rec.provenance, at)} onPage={onPage} />
              </span>
              {!readOnly && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-red-700"
                  aria-label={`Remove ${field.label} ${i + 1}`}
                  onClick={() =>
                    onSave({ [field.path]: rows.filter((_, j) => j !== i) })
                  }
                >
                  <Trash2 className="size-4" />
                </Button>
              )}
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
              {columns.map((col) => {
                const path = `${at}.${col.path}`;
                return (
                  <label
                    key={col.path}
                    data-field
                    className={cn(
                      "flex min-w-0 flex-col gap-1",
                      col.kind === "longtext" && "col-span-full",
                    )}
                  >
                    <span className="text-[11.5px] font-medium text-foreground/55">
                      {col.label}
                    </span>
                    <Editor
                      compact
                      spec={col}
                      value={row[col.path]}
                      flagged={flagged.has(path)}
                      readOnly={readOnly}
                      onSave={(v) => onSave({ [path]: v })}
                    />
                    {rec.hints[path] && (
                      <span className="text-[11.5px] leading-snug text-amber-900">
                        {rec.hints[path]}
                      </span>
                    )}
                  </label>
                );
              })}
            </div>
          </div>
        );
      })}
      {!readOnly && (
        <Button
          variant="outline"
          className="h-10 w-fit rounded-full bg-white"
          onClick={() => onSave({ [field.path]: [...rows, {}] })}
        >
          <Plus /> Add
        </Button>
      )}
    </div>
  );
}

function PagePanel({
  uploadId,
  page,
  onClose,
}: {
  uploadId: string;
  page: Page;
  onClose: () => void;
}): ReactNode {
  return (
    <div
      role="dialog"
      aria-label={`Page ${page.n}`}
      className="fixed inset-0 z-40 flex justify-end bg-black/30"
      onClick={onClose}
    >
      <div
        className="flex h-full w-full max-w-xl flex-col bg-white shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-black/[0.06] p-3">
          <span className="text-[15px] font-semibold">Page {page.n}</span>
          <Button
            variant="ghost"
            size="sm"
            aria-label="Close"
            onClick={onClose}
          >
            <X />
          </Button>
        </div>
        <div className="flex-1 overflow-auto bg-[oklch(0.96_0.01_150)] p-3">
          {page.has_file && page.kind === "image" ? (
            <img
              src={pageUrl(uploadId, page)}
              alt={`Page ${page.n}`}
              className="w-full rounded-lg"
            />
          ) : page.has_file && page.kind === "pdf" ? (
            <iframe
              title={`Page ${page.n}`}
              src={pageUrl(uploadId, page)}
              className="h-full w-full rounded-lg bg-white"
            />
          ) : (
            <p className="p-6 text-center text-[14px] text-foreground/60">
              The photo of this page was deleted. What was read from it stays.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
