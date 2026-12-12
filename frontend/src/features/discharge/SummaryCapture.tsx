import {
  Camera,
  ClipboardPaste,
  FileUp,
  Loader2,
  Printer,
  Sparkles,
} from "lucide-react";
import { type ChangeEvent, useState } from "react";
import { Button } from "@/shared/ui/button";
import { sampleSummary, shrinkImage } from "./api";

type Props = {
  busy: boolean;
  onRead: (body: Blob | string, contentType: string) => void;
};

const STEPS = [
  "Photograph the signed summary, or upload its PDF",
  "Check what was read: anything unsure is yellow",
  "Pick the language, record consent, approve",
];

/** The nurse snaps the printed discharge summary; CareVoice reads it into the care card. */
export function SummaryCapture({ busy, onRead }: Props) {
  const [pasting, setPasting] = useState(false);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);

  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ""; // the same file can be chosen again
    if (!file) return;
    if (file.type === "application/pdf") return onRead(file, file.type);
    if (!file.type.startsWith("image/"))
      return setError("Choose a photo or a PDF.");
    const blob = await shrinkImage(file);
    onRead(blob, blob.type || file.type);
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
        <Loader2 className="size-5 animate-spin" aria-hidden /> Reading the
        summary…
      </p>
    );
  }

  const pick =
    "inline-flex h-14 cursor-pointer items-center justify-center gap-2.5 rounded-full px-6 text-[16px] font-semibold transition-colors focus-within:ring-[3px] focus-within:ring-ring/30";
  return (
    <div className="flex w-full max-w-md flex-col items-center gap-4">
      <div>
        <h2 className="text-[22px] font-semibold tracking-tight">
          Snap the discharge summary
        </h2>
        <p className="mt-1 text-[15px] text-muted-foreground">
          The signed summary is the source. Nobody types it twice.
        </p>
      </div>
      <div className="flex w-full flex-col gap-2.5">
        <label
          className={`${pick} bg-[oklch(0.24_0.04_168)] text-white hover:bg-[oklch(0.3_0.045_168)]`}
        >
          <Camera className="size-5" aria-hidden /> Take a photo
          <input
            type="file"
            accept="image/*"
            capture="environment"
            className="sr-only"
            aria-label="Take a photo of the discharge summary"
            onChange={(e) => void onFile(e)}
          />
        </label>
        <label
          className={`${pick} bg-white text-foreground ring-1 ring-black/10 hover:bg-black/[0.03]`}
        >
          <FileUp className="size-5" aria-hidden /> Upload the PDF or a photo
          <input
            type="file"
            accept="application/pdf,image/jpeg,image/png,image/webp"
            className="sr-only"
            aria-label="Upload the discharge summary"
            onChange={(e) => void onFile(e)}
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
