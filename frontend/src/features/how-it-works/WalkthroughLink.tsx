import { Clapperboard } from "lucide-react";
import { Link, useLocation } from "react-router-dom";
import { cn } from "@/shared/lib/utils";

/** Header button that opens the scrolling walkthrough. */
export function WalkthroughLink({ className }: { className?: string }) {
  const here = useLocation().pathname === "/how-it-works";
  return (
    <Link
      to="/how-it-works"
      aria-current={here ? "page" : undefined}
      className={cn(
        "inline-flex h-8 items-center gap-2 rounded-full bg-white/80 px-3 text-sm font-medium ring-1 ring-black/10 transition-colors hover:bg-white",
        here && "bg-primary/10 text-primary ring-primary/30",
        className,
      )}
    >
      <Clapperboard className="size-4" aria-hidden />
      <span className="sr-only sm:not-sr-only">Walkthrough</span>
    </Link>
  );
}
