import { useQuery } from "@tanstack/react-query";
import { ClipboardList, FilePlus2, FlaskConical, LayoutDashboard, LogOut } from "lucide-react";
import { useState } from "react";
import { NavLink, Outlet, useNavigate } from "react-router-dom";
import { getSession, signOut } from "@/features/auth/session";
import { ResetDemoButton } from "@/features/demo/ResetDemoButton";
import { SimulateDayButton } from "@/features/demo/SimulateDayButton";
import { WalkthroughLink } from "@/features/how-it-works/WalkthroughLink";
import { Ambient } from "@/shared/Ambient";
import { Logo } from "@/shared/Layout";
import { cn } from "@/shared/lib/utils";
import { ModeBadge } from "@/shared/ModeBadge";
import { Toaster } from "@/shared/Toaster";
import { VoiceServicesProvider } from "@/shared/VoiceServicesProvider";
import { AlertToggle } from "./AlertToggle";
import { listDischarges } from "./api";
import { useAlertNotifier } from "./useAlertNotifier";

const LINKS = [
  { to: "/doctor", label: "Patients", icon: LayoutDashboard, end: true },
  { to: "/doctor/discharge/new", label: "New discharge", icon: FilePlus2, end: false },
  { to: "/doctor/templates", label: "Templates", icon: ClipboardList, end: false },
];

/**
 * Staff app shell: a sidebar on desktop (a top bar on small screens) with the main sections,
 * a clearly separate box of demo controls, and who is signed in. Round 2 has no login: it runs
 * as the demo doctor.
 */
export function DoctorLayout() {
  const navigate = useNavigate();
  // Mock sign-in (if any) names the doctor; otherwise the seeded demo doctor.
  const [session] = useState(() => {
    const s = getSession();
    return s?.role === "doctor" && s.name ? s : null;
  });
  const name = session?.name ?? "Dr. Priya";
  const detail = session?.detail ?? "CareVoice Demo Hospital";
  const initial = name.replace(/^Dr\.?\s*/i, "").charAt(0).toUpperCase() || "D";
  // Shares the dashboard's cache: the Patients link shows how many alerts are open.
  const alerts = useQuery({
    queryKey: ["discharges", "alert", ""],
    queryFn: () => listDischarges("alert", ""),
    refetchInterval: 10_000,
  });
  const alertCount = alerts.data?.length ?? 0;
  useAlertNotifier(alerts.data?.length);

  return (
    <div className="relative flex min-h-svh flex-col lg:flex-row">
      <Ambient variant="staff" />
      <aside className="glass sticky top-0 z-30 flex flex-col gap-3 rounded-none border-x-0 border-t-0 px-3 py-3 lg:m-3 lg:h-[calc(100svh-1.5rem)] lg:w-60 lg:shrink-0 lg:gap-5 lg:rounded-2xl lg:border lg:py-4">
        <div className="flex items-center justify-between gap-3 px-2">
          <Logo />
          <div className="lg:hidden">
            <ModeBadge />
          </div>
        </div>

        <nav aria-label="Doctor" className="flex gap-0.5 overflow-x-auto lg:flex-col">
          <p className="eyebrow hidden px-2 pb-1 lg:block">
            Ward
          </p>
          {LINKS.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                cn(
                  "flex shrink-0 items-center gap-2.5 rounded-lg px-2.5 py-2 text-[14.5px] font-medium transition-colors",
                  isActive
                    ? "bg-white/85 text-foreground shadow-[0_1px_2px_rgb(0_0_0/0.06),0_4px_12px_-4px_rgb(0_0_0/0.08)] ring-1 ring-white"
                    : "text-foreground/70 hover:bg-white/60 hover:text-foreground",
                )
              }
            >
              <Icon className="size-4" aria-hidden /> {label}
              {to === "/doctor" && alertCount > 0 && (
                <span
                  className="ml-auto min-w-5 rounded-full bg-red-600 px-1.5 text-center text-[11px] leading-5 font-semibold text-white"
                  title={`${alertCount} open alert${alertCount === 1 ? "" : "s"}`}
                >
                  {alertCount}
                </span>
              )}
            </NavLink>
          ))}
        </nav>
        <div className="hidden lg:block">
          <AlertToggle />
        </div>

        <section aria-label="Demo controls" className="hidden flex-col gap-1 lg:mt-auto lg:flex">
          <p className="eyebrow flex items-center gap-1.5 px-2 pb-1">
            <FlaskConical className="size-3" aria-hidden /> Demo
          </p>
          <SimulateDayButton className="items-stretch" />
          <ResetDemoButton className="[&>button]:w-full" />
          <WalkthroughLink className="h-9 w-full justify-center [&>span]:not-sr-only" />
          <div className="px-1 pt-1">
            <ModeBadge />
          </div>
        </section>

        <div className="hidden items-center gap-2.5 border-t border-black/5 px-2 pt-3 lg:flex" title="Demo sign-in">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground">
            {initial}
          </span>
          <span className="min-w-0 flex-1 text-[13.5px] leading-snug">
            <span className="block truncate font-medium">{name}</span>
            <span className="block truncate text-muted-foreground">{detail}</span>
          </span>
          <button
            type="button"
            aria-label="Sign out"
            title="Sign out"
            onClick={() => {
              signOut();
              navigate("/login");
            }}
            className="rounded-full p-1.5 text-muted-foreground hover:bg-white/70 hover:text-foreground"
          >
            <LogOut className="size-4" aria-hidden />
          </button>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col px-4 py-6 sm:px-8 lg:px-10 lg:py-9">
          {/* Real mode: dictation is transcribed on the server. */}
          <VoiceServicesProvider>
            <Outlet />
          </VoiceServicesProvider>
        </main>
        <footer className="px-6 py-5 text-center text-xs text-muted-foreground">
          This app does not replace your doctor. In an emergency, go to the nearest hospital.
        </footer>
      </div>
      <Toaster />
    </div>
  );
}
