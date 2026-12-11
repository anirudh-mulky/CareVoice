import type { ReportListItem } from "@/shared/api/client";
import { cn } from "@/shared/lib/utils";

const STYLES: Record<ReportListItem["type"], { label: string; className: string; dot: string }> = {
  alert: { label: "Alert", className: "bg-red-600 text-white ring-white/60", dot: "bg-white animate-pulse" },
  minor: { label: "Minor", className: "bg-amber-50 text-amber-900 ring-amber-200", dot: "bg-amber-500" },
  general: { label: "Question", className: "bg-sky-50 text-sky-900 ring-sky-200", dot: "bg-sky-500" },
};

export function ReportTypeBadge({ type }: { type: ReportListItem["type"] }) {
  const style = STYLES[type];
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
