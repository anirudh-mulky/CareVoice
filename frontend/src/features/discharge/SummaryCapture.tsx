import {
  Camera,
  ClipboardPaste,
  FileText,
  FileUp,
  Loader2,
  Plus,
  Printer,
  RotateCcw,
  Sparkles,
  X,
} from "lucide-react";
import { type ChangeEvent, useEffect, useRef, useState } from "react";
import { Button } from "@/shared/ui/button";
import { sampleSummary, shrinkImage } from "./api";

type Props = {
  busy: boolean;
  /** One complete document: a PDF, the pasted text or the sample. Read at once. */
  onRead: (body: Blob | string, contentType: string) => void;
  /** Every photographed page, in order. Read together, only when staff say all are in. */
  onReadPages: (pages: Blob[]) => void;
};

type Page = { id: number; blob: Blob; url: string | null };

export const MAX_PAGES = 10;

const STEPS = [
  "Photograph every page of the signed summary, or upload its PDF",
  "Check what was read: anything unsure is yellow",
  "Pick the language, record consent, approve",
];

/** The nurse snaps every page of the printed discharge summary; once all pages are in,
 *  CareVoice reads them together into one care card. Nothing is read after a single photo. */
export function SummaryCapture({ busy, onRead, onReadPages }: Props) {
  const [pasting, setPasting] = useState(false);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pages, setPages] = useState<Page[]>([]);
  const nextId = useRef(1);

  // Thumbnails are object URLs: free them when the capture screen goes away.
  const pagesRef = useRef(pages);
  useEffect(() => {
    pagesRef.current = pages;
  }, [pages]);
  useEffect(
    () => () => pagesRef.current.forEach((p) => p.url && URL.revokeObjectURL(p.url)),
    [],
  );

  const addFiles = async (files: File[]) => {
    setError(null);
    if (files.some((f) => f.type !== "application/pdf" && !f.type.startsWith("image/")))
      return setError("Choose photos or a PDF.");
    // A single PDF on its own already holds every page: read it straight away.
    const [only] = files;
    if (pages.length === 0 && files.length === 1 && only?.type === "application/pdf")
      return onRead(only, only.type);
    const room = MAX_PAGES - pages.length;
    if (files.length > room)
      setError(`A summary can have ${MAX_PAGES} pages at most.`);
    const added: Page[] = [];
    for (const file of files.slice(0, Math.max(room, 0))) {
      const blob = file.type === "application/pdf" ? file : await shrinkImage(file);
      const url =
        blob.type.startsWith("image/") && typeof URL.createObjectURL === "function"
          ? URL.createObjectURL(blob)
          : null;
      added.push({ id: nextId.current++, blob, url });
    }
    setPages((current) => [...current, ...added]);
  };

  const onFile = (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = ""; // the same file can be chosen again
    if (files.length) void addFiles(files);
  };

  const removePage = (id: number) => {
    setError(null);
    setPages((current) => {
      const gone = current.find((p) => p.id === id);
      if (gone?.url) URL.revokeObjectURL(gone.url);
      return current.filter((p) => p.id !== id);
    });
  };

  const startOver = () => {
    pages.forEach((p) => p.url && URL.revokeObjectURL(p.url));
    setPages([]);
    setError(null);
  };

  const loadSample = async () => {
    setError(null);
    try {
      onRead(await sampleSummary(), "text/plain");
    } catch {
      setError("Could not load the sample summary.");
    }
  };

  if (busy) {
    return (
      <p role="status" className="flex items-center gap-2 py-12 text-lg">
        <Loader2 className="size-5 animate-spin" aria-hidden />
        {pages.length > 1
          ? `Reading all ${pages.length} pages…`
          : "Reading the summary…"}
      </p>
    );
  }

  const pick =
    "inline-flex h-14 cursor-pointer items-center justify-center gap-2.5 rounded-full px-6 text-[16px] font-semibold transition-colors focus-within:ring-[3px] focus-within:ring-ring/30";

  if (pages.length > 0) {
    const full = pages.length >= MAX_PAGES;
    const n = pages.length;
    return (
      <div className="flex w-full max-w-md flex-col items-center gap-4">
        <div>
          <h2 className="text-[22px] font-semibold tracking-tight">
            {n === 1 ? "1 page taken" : `${n} pages taken`}
          </h2>
          <p className="mt-1 text-[15px] text-muted-foreground">
            Take every page of the summary, in order. Nothing is read until you
            tap Read.
          </p>
        </div>
        <ol aria-label="Pages taken" className="grid w-full grid-cols-3 gap-2.5 sm:grid-cols-4">
          {pages.map((page, i) => (
            <li
              key={page.id}
              className="relative aspect-[3/4] overflow-hidden rounded-xl bg-[oklch(0.965_0.004_90)] ring-1 ring-black/[0.06]"
            >
              {page.url ? (
                <img src={page.url} alt={`Page ${i + 1}`} className="size-full object-cover" />
              ) : (
                <span className="flex size-full flex-col items-center justify-center gap-1 text-[12px] text-foreground/60">
                  <FileText className="size-6" aria-hidden />
                  {page.blob.type === "application/pdf" ? "PDF" : `Page ${i + 1}`}
                </span>
              )}
              <span className="absolute bottom-1.5 left-1.5 rounded-full bg-black/65 px-2 py-0.5 text-[11.5px] font-semibold text-white">
                {i + 1}
              </span>
              <button
                type="button"
                onClick={() => removePage(page.id)}
                aria-label={`Remove page ${i + 1}`}
                className="absolute top-1 right-1 grid size-8 place-items-center rounded-full bg-white/90 text-foreground shadow-sm hover:bg-white"
              >
                <X className="size-4" aria-hidden />
              </button>
            </li>
          ))}
          {!full && (
            <li>
              <label className="flex aspect-[3/4] cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-black/15 text-[12.5px] font-medium text-foreground/70 hover:border-primary/50 hover:text-primary focus-within:ring-[3px] focus-within:ring-ring/30">
                <Plus className="size-5" aria-hidden />
                Next page
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  className="sr-only"
                  aria-label={`Take a photo of page ${n + 1}`}
                  onChange={onFile}
                />
              </label>
            </li>
          )}
        </ol>
        <div className="flex w-full flex-col gap-2.5">
          <Button
            className="h-14 rounded-full text-[16px] font-semibold"
            onClick={() => onReadPages(pages.map((p) => p.blob))}
          >
            <Sparkles aria-hidden />
            {n === 1 ? "Done, read this page" : `Done, read all ${n} pages`}
          </Button>
          <div className="flex flex-wrap justify-center gap-2">
            {!full && (
              <label
                className={`${pick} h-11 bg-white px-4 text-[14.5px] text-foreground ring-1 ring-black/10 hover:bg-black/[0.03]`}
              >
                <FileUp className="size-4" aria-hidden /> Add from files
                <input
                  type="file"
                  multiple
                  accept="application/pdf,image/jpeg,image/png,image/webp"
                  className="sr-only"
                  aria-label="Add pages from files"
                  onChange={onFile}
                />
              </label>
            )}
            <Button variant="ghost" className="h-11 rounded-full" onClick={startOver}>
              <RotateCcw aria-hidden /> Start over
            </Button>
          </div>
        </div>
        {error && (
          <p role="alert" className="text-sm font-medium text-red-800">
            {error}
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="flex w-full max-w-md flex-col items-center gap-4">
      <div>
        <h2 className="text-[22px] font-semibold tracking-tight">
          Snap the discharge summary
        </h2>
        <p className="mt-1 text-[15px] text-muted-foreground">
          Take a photo of each page, then read them together. Nobody types it
          twice.
        </p>
      </div>
      <div className="flex w-full flex-col gap-2.5">
        <label
          className={`${pick} bg-[oklch(0.24_0.04_168)] text-white hover:bg-[oklch(0.3_0.045_168)]`}
        >
          <Camera className="size-5" aria-hidden /> Photograph page 1
          <input
            type="file"
            accept="image/*"
            capture="environment"
            className="sr-only"
            aria-label="Take a photo of the discharge summary"
            onChange={onFile}
          />
        </label>
        <label
          className={`${pick} bg-white text-foreground ring-1 ring-black/10 hover:bg-black/[0.03]`}
        >
          <FileUp className="size-5" aria-hidden /> Upload the PDF or photos
          <input
            type="file"
            multiple
            accept="application/pdf,image/jpeg,image/png,image/webp"
            className="sr-only"
            aria-label="Upload the discharge summary"
            onChange={onFile}
          />
        </label>
      </div>
      {pasting ? (
        <div className="flex w-full flex-col gap-2 text-left">
          <label
            htmlFor="summary-text"
            className="text-[13.5px] font-medium text-foreground/70"
          >
            The summary's text
          </label>
          <textarea
            id="summary-text"
            rows={8}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={
              "Name: …\nDiagnosis: …\nAllergies: …\nMedicines on discharge:\n1. …"
            }
            className="w-full rounded-xl border border-transparent bg-[oklch(0.965_0.004_90)] p-3 font-mono text-[13.5px] outline-none focus-visible:border-primary/40 focus-visible:bg-white"
          />
          <Button
            className="rounded-full"
            disabled={!text.trim()}
            onClick={() => onRead(text, "text/plain")}
          >
            Read this text
          </Button>
        </div>
      ) : (
        <Button
          variant="ghost"
          className="rounded-full"
          onClick={() => setPasting(true)}
        >
          <ClipboardPaste aria-hidden /> Paste the text instead
        </Button>
      )}
      <div className="flex flex-wrap justify-center gap-2 border-t border-black/[0.06] pt-4">
        <Button
          variant="outline"
          className="rounded-full bg-white"
          onClick={() => void loadSample()}
        >
          <Sparkles aria-hidden /> Use the sample summary
        </Button>
        <Button asChild variant="ghost" className="rounded-full">
          <a
            href="/api/v1/discharges/summary/sample"
            target="_blank"
            rel="noreferrer"
          >
            <Printer aria-hidden /> Print it to photograph
          </a>
        </Button>
      </div>
      {error && (
        <p role="alert" className="text-sm font-medium text-red-800">
          {error}
        </p>
      )}
    </div>
  );
}

export const SUMMARY_STEPS = STEPS;
