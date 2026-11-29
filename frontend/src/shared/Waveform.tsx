import { cn } from "@/shared/lib/utils";

const HEIGHTS = [0.45, 0.8, 1, 0.6, 0.9, 0.5, 0.75, 0.4];

/** Animated voice bars, echoing the logo. Decorative. */
export function Waveform({ bars = 8, className, barClassName }: { bars?: number; className?: string; barClassName?: string }) {
  return (
    <span aria-hidden className={cn("flex h-6 items-center gap-[3px]", className)}>
      {Array.from({ length: bars }, (_, i) => (
        <span
          key={i}
          className={cn("animate-wave h-full w-[3px] rounded-full bg-current", barClassName)}
          style={{ animationDelay: `${(i % HEIGHTS.length) * -0.15}s`, height: `${(HEIGHTS[i % HEIGHTS.length] ?? 1) * 100}%` }}
        />
      ))}
    </span>
  );
}
