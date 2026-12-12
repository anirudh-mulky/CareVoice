import type { DischargeOut } from "@/shared/api/client";
import { cn } from "@/shared/lib/utils";

const STYLES: Record<
  DischargeOut["status"],
  { label: string; className: string; dot: string }
> = {
  alert: {
    label: "Alert",
    className: "bg-red-600 text-white ring-white/60",
    dot: "bg-white animate-pulse",
  },
  needs_followup: {
    label: "Needs follow-up",
    className: "bg-amber-50 text-amber-900 ring-amber-200",
    dot: "bg-amber-500",
  },
  sent: {
    label: "Sent",
    className: "bg-sky-50 text-sky-900 ring-sky-200",
    dot: "bg-sky-500",
  },
  understood: {
    label: "Understood",
    className: "bg-emerald-50 text-emerald-900 ring-emerald-200",
    dot: "bg-emerald-600",
  },
  draft: {
    label: "Draft",
    className: "bg-muted text-muted-foreground ring-border",
    dot: "bg-muted-foreground/50",
  },
  closed: {
    label: "Closed",
    className: "bg-muted text-muted-foreground ring-border",
    dot: "bg-muted-foreground/50",
  },
};

/** A quiet status pill: a coloured dot and a word, so colour is never the only signal. */
export function StatusBadge({ status }: { status: DischargeOut["status"] }) {
  const style = STYLES[status];
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[12.5px] leading-5 font-semibold whitespace-nowrap ring-1 ring-inset",
        style.className,
      )}
    >
      <span className={cn("size-1.5 rounded-full", style.dot)} aria-hidden />
      {style.label}
    </span>
  );
}
