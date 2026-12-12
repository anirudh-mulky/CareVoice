import { Check } from "lucide-react";
import { cn } from "@/shared/lib/utils";

const STEPS = ["Capture", "Check", "Approve", "Share"] as const;

/** Where the doctor is in the discharge: Dictate -> Check -> Approve -> Share. */
export function DischargeSteps({ current }: { current: number }) {
  return (
    <ol
      aria-label="Discharge steps"
      className="flex w-full items-center gap-1 overflow-x-auto rounded-full bg-white p-1.5 shadow-[0_1px_2px_rgb(0_0_0/0.04)] xl:w-auto"
    >
      {STEPS.map((label, i) => {
        const done = i < current;
        const active = i === current;
        return (
          <li
            key={label}
            aria-current={active ? "step" : undefined}
            className={cn(
              "flex min-w-0 items-center justify-center gap-2 rounded-full px-3 py-2 xl:flex-none xl:px-4",
              active
                ? "flex-none bg-[oklch(0.24_0.04_168)] text-white"
                : "flex-1",
            )}
          >
            <span
              className={cn(
                "flex size-6 shrink-0 items-center justify-center rounded-full text-[12px] font-semibold tabular-nums",
                done && "bg-emerald-100 text-emerald-800",
                active && "bg-[oklch(0.86_0.1_80)] text-[oklch(0.24_0.04_168)]",
                !done && !active && "bg-black/[0.05] text-muted-foreground",
              )}
            >
              {done ? <Check className="size-3.5" aria-hidden /> : i + 1}
            </span>
            <span
              className={cn(
                "truncate text-[14px] font-medium",
                active
                  ? "text-white"
                  : done
                    ? "text-foreground"
                    : "text-muted-foreground",
                !active && "max-sm:hidden",
              )}
            >
              {label}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
