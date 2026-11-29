import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { Button } from "@/shared/ui/button";
import { Ambient } from "@/shared/Ambient";
import { ModeBadge } from "@/shared/ModeBadge";
import { Toaster } from "@/shared/Toaster";

export function Logo() {
  return (
    <Link to="/" className="flex items-center gap-2.5">
      <img src="/favicon.svg" alt="" className="size-7" />
      <span className="font-display text-[22px] leading-none font-medium tracking-tight">CareVoice</span>
    </Link>
  );
}

/** Staff and demo shell. `actions` sit in the header beside the mode badge (e.g. demo reset). */
export function Layout({ children, actions }: { children: ReactNode; actions?: ReactNode }) {
  return (
    <div className="relative flex min-h-svh flex-col">
      <Ambient variant="hero" />
      <header className="glass sticky top-3 z-30 mx-3 mt-3 flex items-center justify-between gap-3 rounded-full py-2 pr-2 pl-5 sm:mx-auto sm:w-[calc(100%-2.5rem)] sm:max-w-6xl">
        <Logo />
        <div className="flex items-center justify-end gap-3">
          {actions}
          <Button asChild size="sm" className="rounded-full px-4">
            <Link to="/login">Sign in</Link>
          </Button>
          {/* The long badge would push the header onto two lines on a phone. */}
          <div className="hidden sm:block">
            <ModeBadge />
          </div>
        </div>
      </header>
      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col px-5">{children}</main>
      <footer className="mx-auto w-full max-w-6xl px-5 py-6 text-center text-xs text-muted-foreground">
        This app does not replace your doctor. In an emergency, go to the nearest hospital.
      </footer>
      <Toaster />
    </div>
  );
}
