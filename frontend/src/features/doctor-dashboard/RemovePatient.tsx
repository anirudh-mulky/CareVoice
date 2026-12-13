import { useQueryClient } from "@tanstack/react-query";
import { UserMinus } from "lucide-react";
import { useState } from "react";
import { cn } from "@/shared/lib/utils";
import { toast } from "@/shared/toast";
import { removePatient } from "./api";

/**
 * "Remove patient", once the care days are over. Asks once, then takes the patient off the
 * dashboard and off their own pages. The hospital's record is kept.
 */
export function RemovePatient({
  dischargeId,
  name,
  onRemoved,
  className,
}: {
  dischargeId: string;
  name: string;
  onRemoved?: () => void;
  className?: string;
}) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const queryClient = useQueryClient();

  const remove = async () => {
    setBusy(true);
    try {
      await removePatient(dischargeId);
      toast(`${name} was removed. Their record is kept.`);
      void queryClient.invalidateQueries({ queryKey: ["discharges"] });
      void queryClient.invalidateQueries({ queryKey: ["discharge", dischargeId] });
      setAsking(false);
      onRemoved?.();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not remove the patient.", "error");
    } finally {
      setBusy(false);
    }
  };

  if (!asking) {
    return (
      <button
        type="button"
        onClick={() => setAsking(true)}
        className={cn(
          "inline-flex h-9 items-center gap-1.5 rounded-full px-3.5 text-[13.5px] font-semibold text-foreground/80 ring-1 ring-black/15 hover:bg-black/[0.04]",
          className,
        )}
      >
        <UserMinus className="size-4" aria-hidden /> Remove patient
      </button>
    );
  }
  return (
    <div
      role="group"
      aria-label={`Remove ${name}`}
      className={cn("flex flex-col gap-2 rounded-xl bg-black/[0.04] p-3 text-[13.5px]", className)}
    >
      <p className="text-foreground/85">
        Remove {name}? Their care is over: they stop seeing their card and records here. The
        hospital keeps everything.
      </p>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => void remove()}
          className="h-9 rounded-full bg-foreground px-3.5 font-semibold text-background disabled:opacity-60"
        >
          {busy ? "Removing…" : "Yes, remove"}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => setAsking(false)}
          className="h-9 rounded-full px-3 ring-1 ring-black/10"
        >
          Cancel
        </button>
      </div>
    </div>
  );
}
