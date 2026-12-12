import { useQuery } from "@tanstack/react-query";
import { ClipboardCopy, NotebookText, Square, Volume2 } from "lucide-react";
import { useEffect, useState } from "react";
import { recoveryBrief } from "@/features/discharge/api";
import { cn } from "@/shared/lib/utils";
import { Button } from "@/shared/ui/button";

const DOT: Record<string, string> = {
  alert: "bg-red-600",
  warn: "bg-amber-500",
  ok: "bg-emerald-500",
  info: "bg-black/25",
};

/** What happened at home, in English, for the doctor at the follow-up visit (about 30 s). */
export function RecoveryBrief({
  dischargeId,
  className,
}: {
  dischargeId: string;
  className?: string;
}) {
  const brief = useQuery({
    queryKey: ["brief", dischargeId],
    queryFn: () => recoveryBrief(dischargeId),
    refetchInterval: 30_000,
  });
  const [speaking, setSpeaking] = useState(false);
  const [copied, setCopied] = useState(false);
  const canSpeak = typeof window !== "undefined" && "speechSynthesis" in window;
  useEffect(
    () => () => void (canSpeak && window.speechSynthesis.cancel()),
    [canSpeak],
  );

  if (!brief.data) return null;
  const data = brief.data;

  const speak = () => {
    if (!canSpeak) return;
    window.speechSynthesis.cancel();
    if (speaking) return setSpeaking(false);
    const say = new SpeechSynthesisUtterance(data.text);
    say.lang = "en-IN";
    say.onend = () => setSpeaking(false);
    setSpeaking(true);
    window.speechSynthesis.speak(say);
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(data.text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // clipboard blocked: the text is on screen to select
    }
  };

  return (
    <section
      aria-labelledby="brief-title"
      className={cn(
        "rounded-[22px] bg-white p-5 shadow-[0_1px_2px_rgb(0_0_0/0.04)] sm:p-6",
        className,
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2
            id="brief-title"
            className="flex items-center gap-2 text-[18px] font-semibold"
          >
            <NotebookText className="size-5 text-foreground/70" aria-hidden />{" "}
            Recovery brief
          </h2>
          <p className="mt-0.5 text-[13.5px] text-muted-foreground">
            For the follow-up visit: what happened at home, from the record.
            About 30 seconds.
          </p>
        </div>
        <div className="flex gap-2">
          {canSpeak && (
            <Button
              variant="outline"
              size="sm"
              className="rounded-full bg-white"
              onClick={speak}
            >
              {speaking ? <Square aria-hidden /> : <Volume2 aria-hidden />}{" "}
              {speaking ? "Stop" : "Read aloud"}
            </Button>
          )}
          <Button
            variant="ghost"
            size="sm"
            className="rounded-full"
            onClick={() => void copy()}
          >
            <ClipboardCopy aria-hidden /> {copied ? "Copied" : "Copy"}
          </Button>
        </div>
      </div>
      <dl className="mt-4 grid gap-x-4 gap-y-2.5 text-[14.5px] sm:grid-cols-[9rem_minmax(0,1fr)]">
        {data.lines.map((line) => (
          <div key={line.label} className="contents">
            <dt className="flex items-center gap-2 font-medium text-foreground/65">
              <span
                aria-hidden
                className={cn(
                  "size-2 shrink-0 rounded-full",
                  DOT[line.tone] ?? DOT.info,
                )}
              />
              {line.label}
            </dt>
            <dd className="text-foreground/90">{line.text}</dd>
          </div>
        ))}
      </dl>
      {data.open_items.length > 0 && (
        <ul className="mt-4 flex flex-col gap-1 rounded-2xl bg-amber-50 px-4 py-3 text-[14px] font-medium text-amber-950 ring-1 ring-amber-200">
          {data.open_items.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      )}
    </section>
  );
}
