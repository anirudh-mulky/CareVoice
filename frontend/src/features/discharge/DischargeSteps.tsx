import { Check } from "lucide-react";
import { cn } from "@/shared/lib/utils";

const STEPS = ["Dictate", "Check", "Approve", "Share"] as const;

/** Where the doctor is in the discharge: Dictate -> Check -> Approve -> Share. */
export function DischargeSteps({ current }: { current: number }) {
  return (
    <ol aria-label="Discharge steps" className="flex items-center gap-2 overflow-x-auto">
      {STEPS.map((label, i) => {
        const done = i < current;
        const active = i === current;
        return (
          <li key={label} aria-current={active ? "step" : undefined} className="flex shrink-0 items-center gap-2">
            <span
              className={cn(
                "flex size-7 items-center justify-center rounded-full text-[13px] font-semibold",
                done && "bg-primary text-primary-foreground",
                active && "bg-primary/15 text-primary ring-2 ring-primary",
                !done && !active && "bg-muted text-muted-foreground",
              )}
            >
              {done ? <Check className="size-4" aria-hidden /> : i + 1}
            </span>
            <span className={cn("text-[14.5px] font-medium", active || done ? "text-foreground" : "text-muted-foreground")}>
              {label}
            </span>
            {i < STEPS.length - 1 && (
              <span className={cn("mx-1 h-px w-6 sm:w-12", done ? "bg-primary" : "bg-border")} aria-hidden />
            )}
          </li>
        );
      })}
    </ol>
  );
}
