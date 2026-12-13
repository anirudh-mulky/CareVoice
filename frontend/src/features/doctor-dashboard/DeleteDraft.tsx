import { useQueryClient } from "@tanstack/react-query";
import { Trash2 } from "lucide-react";
import { useState } from "react";
import { cn } from "@/shared/lib/utils";
import { toast } from "@/shared/toast";
import { discardDraft } from "./api";

/** "Delete draft": asks once, then the unsent draft leaves every list. */
export function DeleteDraft({
  dischargeId,
  name,
  onDeleted,
  className,
  dark = false,
}: {
  dischargeId: string;
  name: string;
  onDeleted?: () => void;
  className?: string;
  /** On a dark panel (the discharge screen's approval box). */
  dark?: boolean;
}) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const queryClient = useQueryClient();

  const remove = async () => {
    setBusy(true);
    try {
      await discardDraft(dischargeId);
      toast(`The draft for ${name} was deleted.`);
      void queryClient.invalidateQueries({ queryKey: ["discharges"] });
      setAsking(false);
      onDeleted?.();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not delete the draft.", "error");
    } finally {
      setBusy(false);
    }
  };

  if (!asking) {
    return (
      <button
        type="button"
        onClick={() => setAsking(true)}
        aria-label={`Delete the draft for ${name}`}
        className={cn(
          "inline-flex h-10 items-center gap-1.5 rounded-full px-3.5 text-[14px] font-medium ring-1 @xl:h-9 @xl:text-[13.5px]",
          dark
            ? "text-white/75 ring-white/20 hover:bg-white/10 hover:text-white"
            : "text-foreground/75 ring-black/10 hover:bg-red-50 hover:text-red-800",
          className,
        )}
      >
        <Trash2 className="size-4" aria-hidden /> Delete draft
      </button>
    );
  }
  return (
    <span
      role="group"
      aria-label={`Delete the draft for ${name}`}
      className={cn("inline-flex flex-wrap items-center gap-2 text-[13.5px]", className)}
    >
      <span className={dark ? "text-white/85" : "text-foreground/80"}>
        Delete this draft? It was never sent.
      </span>
      <button
        type="button"
        disabled={busy}
        onClick={() => void remove()}
        className="h-9 rounded-full bg-red-600 px-3.5 font-semibold text-white hover:bg-red-700 disabled:opacity-60"
      >
        {busy ? "Deleting…" : "Yes, delete"}
      </button>
      <button
        type="button"
        disabled={busy}
        onClick={() => setAsking(false)}
        className={cn("h-9 rounded-full px-3 ring-1", dark ? "ring-white/25" : "ring-black/10")}
      >
        Keep it
      </button>
    </span>
  );
}
