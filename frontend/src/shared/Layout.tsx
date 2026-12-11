import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { Button } from "@/shared/ui/button";
import { ModeBadge } from "@/shared/ModeBadge";
import { Toaster } from "@/shared/Toaster";

export function Logo() {
  return (
    <Link to="/" className="flex items-center gap-2.5">
      <img src="/favicon.svg" alt="" className="size-7 shrink-0" />
      <span className="font-display text-[19px] leading-none font-medium tracking-tight min-[380px]:text-[22px]">CareVoice</span>
    </Link>
  );
}

/** Staff and demo shell. `actions` sit in the header beside the mode badge (e.g. demo reset). */
export function Layout({ children, actions }: { children: ReactNode; actions?: ReactNode }) {
  return (
    <div className="relative flex min-h-svh flex-col">
      <div aria-hidden className="fixed inset-0 -z-10 overflow-hidden bg-[oklch(0.955_0.005_90)]">
        <div className="absolute -top-40 right-[-10%] size-[720px] rounded-full bg-[oklch(0.9_0.05_155)] opacity-70 blur-[120px]" />
        <div className="absolute -top-48 left-[10%] size-[520px] rounded-full bg-[oklch(0.93_0.06_85)] opacity-60 blur-[120px]" />
        <div className="absolute inset-x-0 top-0 h-[460px] bg-[radial-gradient(oklch(0.24_0.04_168/0.09)_1px,transparent_1px)] [background-size:22px_22px] [mask-image:linear-gradient(to_bottom,black,transparent)]" />
      </div>
      <header className="sticky top-3 z-30 mx-3 mt-3 flex items-center justify-between gap-2 rounded-full bg-white/85 py-2 pr-2 pl-3.5 shadow-[0_8px_30px_-12px_rgb(41_37_30/0.25)] ring-1 ring-black/[0.05] backdrop-blur-xl sm:mx-auto sm:w-[calc(100%-2.5rem)] sm:max-w-6xl sm:gap-3 sm:py-2.5 sm:pl-5">
        <Logo />
        <div className="flex shrink-0 items-center justify-end gap-1.5 sm:gap-3">
          {actions}
          <Button asChild size="sm" className="rounded-full px-3 sm:px-4">
            <Link to="/login">Sign in</Link>
          </Button>
          {/* The long badge would push the header onto two lines on a phone. */}
          <div className="hidden sm:block">
            <ModeBadge />
          </div>
        </div>
      </header>
      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col px-4 sm:px-5">{children}</main>
      <footer className="mx-auto w-full max-w-6xl px-5 py-6 text-center text-[13px] text-foreground/70">
        This app does not replace your doctor. In an emergency, go to the nearest hospital.
      </footer>
      <Toaster />
    </div>
  );
}
