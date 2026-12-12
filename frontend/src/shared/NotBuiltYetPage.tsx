import { ArrowLeft } from "lucide-react";
import { Link, useLocation } from "react-router-dom";
import { Button } from "@/shared/ui/button";

/** Placeholder for screens that later build parts add. Never a blank page. */
export function NotBuiltYetPage() {
  const { pathname } = useLocation();
  return (
    <div className="flex flex-1 items-center justify-center py-12">
      <div className="relative flex w-full max-w-lg flex-col items-center gap-4 overflow-hidden rounded-[28px] bg-white px-6 py-12 text-center shadow-[0_1px_2px_rgb(0_0_0/0.04)]">
        <span aria-hidden className="absolute -top-10 -right-8 size-32 rounded-full bg-[oklch(0.86_0.1_80)] opacity-40" />
        <span
          aria-hidden
          className="absolute -bottom-16 -left-10 size-40 rounded-full bg-[oklch(0.39_0.065_163)] opacity-[0.1]"
        />
        <p className="relative font-display text-[64px] leading-none font-medium text-primary/40">404</p>
        <h1 className="relative font-display text-[30px] leading-tight font-medium tracking-[-0.02em]">
          This screen is on its way
        </h1>
        <p className="relative max-w-md text-[16px] text-foreground/75">
          <code className="rounded bg-[oklch(0.965_0.004_90)] px-1.5 py-0.5 text-[14px]">{pathname}</code> is not built yet. Head
          back to choose your role.
        </p>
        <Button asChild size="lg" className="relative">
          <Link to="/">
            <ArrowLeft /> Back to start
          </Link>
        </Button>
      </div>
    </div>
  );
}
