import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Bell,
  Building2,
  ClipboardList,
  FlaskConical,
  LayoutDashboard,
  LogOut,
  Mic,
  Users,
} from "lucide-react";
import {
  Link,
  Navigate,
  NavLink,
  Outlet,
  useLocation,
  useNavigate,
} from "react-router-dom";
import {
  can,
  type Me,
  roleLine,
  staffLogout,
  useAuthOptions,
  useMe,
} from "@/shared/auth";
import { RouteLoading } from "@/shared/RouteLoading";
import { ResetDemoButton } from "@/features/demo/ResetDemoButton";
import { SimulateDayButton } from "@/features/demo/SimulateDayButton";
import { WalkthroughLink } from "@/features/how-it-works/WalkthroughLink";
import { cn } from "@/shared/lib/utils";
import { useMediaQuery } from "@/shared/hooks/useIsPhone";
import { ModeBadge } from "@/shared/ModeBadge";
import { Toaster } from "@/shared/Toaster";
import { VoiceServicesProvider } from "@/shared/VoiceServicesProvider";
import { AlertToggle } from "./AlertToggle";
import { listDischarges } from "./api";
import { useAlertNotifier } from "./useAlertNotifier";

/** Where the doctor is, for the top bar. */
function pageName(pathname: string): string {
  if (pathname.startsWith("/doctor/discharge")) return "New discharge";
  if (pathname.startsWith("/doctor/templates")) return "Templates";
  if (pathname.startsWith("/doctor/reports")) return "Report";
  if (pathname.startsWith("/doctor/patients")) return "Patient";
  if (pathname.startsWith("/doctor/staff")) return "Staff";
  if (pathname.startsWith("/doctor/me")) return "My profile";
  return "Overview";
}

const LINKS = [
  {
    to: "/doctor",
    label: "Patients",
    icon: LayoutDashboard,
    end: true,
    action: null,
  },
  {
    to: "/doctor/templates",
    label: "Templates",
    icon: ClipboardList,
    end: false,
    action: null,
  },
  // Admins and medical superintendents: invite staff, check registrations.
  {
    to: "/doctor/staff",
    label: "Staff",
    icon: Users,
    end: false,
    action: "invite_staff",
  },
];

/* Light-on-dark overrides for the shared demo buttons, which are styled for light surfaces. */
const ON_DARK_BUTTON =
  "[&_button]:h-10 [&_button]:w-full [&_button]:justify-start [&_button]:rounded-xl [&_button]:border-white/10! [&_button]:bg-white/[0.06]! [&_button]:px-3 [&_button]:text-white/85! [&_button]:shadow-none! [&_button]:backdrop-blur-none [&_button:hover]:bg-white/[0.12]!";

/** The CareVoice mark and name, in white for the dark sidebar. */
function SidebarLogo() {
  return (
    <Link
      to="/"
      className="flex shrink-0 items-center gap-2.5"
      aria-label="CareVoice home"
    >
      <img
        src="/favicon.svg"
        alt=""
        className="size-8 shrink-0 rounded-lg ring-1 ring-white/15"
      />
      <span className="font-display text-[23px] leading-none font-medium tracking-[-0.02em] text-white">
        CareVoice
      </span>
    </Link>
  );
}

/**
 * Staff app shell: a deep-green sidebar on desktop (a top bar on small screens) with the main
 * sections, a clearly separate box of demo controls, and who is signed in. Only a signed-in
 * staff member gets in; anyone else goes to the sign-in page and comes back afterwards.
 */
export function DoctorLayout() {
  const me = useMe();
  const { pathname } = useLocation();
  if (me.isPending) return <RouteLoading />;
  if (!me.data)
    return (
      <Navigate
        to={`/login?role=doctor&next=${encodeURIComponent(pathname)}`}
        replace
      />
    );
  return <DoctorShell me={me.data} />;
}

function DoctorShell({ me }: { me: Me }) {
  const name = me.name;
  const detail = roleLine(me);
  const links = LINKS.filter((l) => !l.action || can(me, l.action));
  const canDischarge = can(me, "prepare_discharge");
  // A real hospital deploy has no demo controls: no Reset demo, no Simulate next day.
  const demo = useAuthOptions().data?.demo_login ?? false;
  // Below `lg` the sidebar is a top bar (Tailwind's lg is 1024px).
  const topBar = useMediaQuery("(max-width: 1023px)");
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { pathname } = useLocation();
  const initial =
    name
      .replace(/^Dr\.?\s*/i, "")
      .charAt(0)
      .toUpperCase() || "D";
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
      {/* Warm stone canvas: a soft sage glow and a faint dot grid at the top, fading out. */}
      <div
        aria-hidden
        className="fixed inset-0 -z-10 overflow-hidden bg-[oklch(0.955_0.005_90)]"
      >
        <div className="absolute -top-40 right-[-10%] size-[720px] rounded-full bg-[oklch(0.9_0.05_155)] opacity-70 blur-[120px]" />
        <div className="absolute -top-48 left-[20%] size-[520px] rounded-full bg-[oklch(0.93_0.06_85)] opacity-60 blur-[120px]" />
        <div className="absolute inset-x-0 top-0 h-[460px] bg-[radial-gradient(oklch(0.24_0.04_168/0.09)_1px,transparent_1px)] [background-size:22px_22px] [mask-image:linear-gradient(to_bottom,black,transparent)]" />
      </div>
      <aside className="sticky top-0 z-30 flex flex-col gap-3 overflow-hidden bg-[oklch(0.24_0.04_168)] px-3 py-3 text-white shadow-[0_20px_50px_-30px_rgb(0_0_0/0.6)] lg:m-3 lg:h-[calc(100svh-1.5rem)] lg:w-[264px] lg:shrink-0 lg:gap-6 lg:rounded-[24px] lg:px-4 lg:py-5">
        {/* The landing page's shapes, quietly, behind the lower half. */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 bottom-0 hidden h-[60%] lg:block"
        >
          <span className="animate-float absolute -bottom-24 -left-20 size-64 rounded-full bg-[oklch(0.39_0.065_163)] opacity-60" />
          <span className="animate-float absolute -right-16 bottom-40 size-40 rounded-full bg-[oklch(0.86_0.1_80)] opacity-[0.12] [animation-delay:-5s]" />
        </div>

        <div className="relative flex items-center justify-between gap-3 px-1.5">
          <SidebarLogo />
          {/* On a narrow phone the badge gives way (ending in "…"), never the profile button. */}
          <div className="flex min-w-0 items-center gap-2 lg:hidden [&_[role=status]]:min-w-0 [&_[role=status]]:shrink [&_[role=status]]:justify-start [&_[role=status]]:overflow-hidden [&_[role=status]]:bg-white/10 [&_[role=status]]:text-ellipsis [&_[role=status]]:whitespace-nowrap [&_[role=status]]:text-white/80">
            <ModeBadge compact />
            <Link
              to="/doctor/me"
              aria-label="My profile"
              className="grid size-9 shrink-0 place-items-center rounded-full bg-[oklch(0.86_0.1_80)] font-display text-[15px] text-[oklch(0.24_0.04_168)]"
            >
              {initial}
            </Link>
          </div>
        </div>

        <nav
          aria-label="Doctor"
          className={cn(
            "relative grid gap-1 lg:flex lg:flex-col",
            links.length + Number(canDischarge) > 3
              ? "grid-cols-4"
              : "grid-cols-3",
          )}
        >
          {canDischarge && (
            <NavLink
              to="/doctor/discharge/new"
              aria-label="New discharge"
              className={({ isActive }) =>
                cn(
                  "group flex shrink-0 items-center justify-center gap-2 rounded-xl px-2 py-2.5 text-[14px] font-semibold transition-all lg:mb-5 lg:h-12 lg:justify-center lg:gap-2.5 lg:rounded-full lg:px-3 lg:text-[15px]",
                  isActive
                    ? "bg-white text-foreground"
                    : "bg-[oklch(0.86_0.1_80)] text-[oklch(0.24_0.04_168)] hover:-translate-y-px hover:brightness-105",
                )
              }
            >
              <Mic className="size-4" aria-hidden />
              <span className="lg:hidden">Discharge</span>
              <span className="hidden lg:inline">New discharge</span>
            </NavLink>
          )}

          <p className="hidden px-3 pb-1.5 text-[11px] font-semibold tracking-[0.14em] text-white/40 uppercase lg:block">
            Ward
          </p>
          {links.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                cn(
                  "relative flex shrink-0 items-center justify-center gap-2 rounded-xl px-2 py-2.5 text-[14px] font-medium lg:justify-start lg:gap-3 lg:px-3 lg:text-[14.5px] transition-colors lg:h-11",
                  isActive
                    ? "bg-white/[0.1] text-white"
                    : "text-white/65 hover:bg-white/[0.06] hover:text-white",
                )
              }
            >
              {({ isActive }) => (
                <>
                  {isActive && (
                    <span
                      aria-hidden
                      className="absolute top-2.5 bottom-2.5 left-0 hidden w-[3px] rounded-full bg-[oklch(0.86_0.1_80)] lg:block"
                    />
                  )}
                  <Icon
                    className="size-[18px] max-[400px]:hidden"
                    aria-hidden
                  />{" "}
                  {label}
                  {to === "/doctor" && alertCount > 0 && (
                    <span
                      className="min-w-5 rounded-full bg-red-500 lg:ml-auto px-1.5 text-center text-[11px] leading-5 font-semibold text-white"
                      title={`${alertCount} open alert${alertCount === 1 ? "" : "s"}`}
                    >
                      {alertCount}
                    </span>
                  )}
                </>
              )}
            </NavLink>
          ))}
        </nav>

        <div className="relative hidden lg:block [&_button]:h-11 [&_button]:w-full [&_button]:rounded-xl [&_button]:px-3 [&_button]:text-white/65 [&_button:hover]:bg-white/[0.06] [&_button:hover]:text-white [&_p]:px-3 [&_p]:text-white/55 [&_svg]:size-[18px]">
          <AlertToggle />
        </div>

        <section
          aria-label={demo ? "Demo controls" : "Help"}
          className="relative hidden flex-col gap-1.5 rounded-2xl bg-white/[0.05] p-2.5 ring-1 ring-white/10 backdrop-blur-sm lg:mt-auto lg:flex"
        >
          {demo && (
            <>
              <p className="flex items-center gap-1.5 px-1.5 pt-0.5 pb-1 text-[11px] font-semibold tracking-[0.14em] text-white/45 uppercase">
                <FlaskConical className="size-3" aria-hidden /> Demo
              </p>
              <SimulateDayButton className={ON_DARK_BUTTON} />
              <ResetDemoButton className={ON_DARK_BUTTON} />
            </>
          )}
          <WalkthroughLink className="h-10 w-full justify-start rounded-xl bg-white/[0.06]! px-3 text-white/85 ring-white/10! hover:bg-white/[0.12]! [&>span]:not-sr-only" />
          <div className="px-1 pt-1.5 [&_[role=status]]:bg-white/10 [&_[role=status]]:text-white/75">
            <ModeBadge />
          </div>
        </section>

        <div className="relative hidden items-center gap-1 rounded-2xl pt-1 lg:flex">
          <Link
            to="/doctor/me"
            title="My profile"
            className="flex min-w-0 flex-1 items-center gap-3 rounded-2xl px-1.5 py-1.5 transition-colors hover:bg-white/[0.06]"
          >
            <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-[oklch(0.86_0.1_80)] font-display text-[17px] text-[oklch(0.24_0.04_168)]">
              {initial}
            </span>
            <span className="min-w-0 flex-1 text-[13.5px] leading-snug">
              <span className="block truncate font-semibold text-white">
                {name}
              </span>
              <span className="block truncate text-white/55">{detail}</span>
            </span>
          </Link>
          <button
            type="button"
            aria-label="Sign out"
            title="Sign out"
            onClick={() => {
              void staffLogout()
                .catch(() => undefined)
                .finally(() => {
                  queryClient.clear();
                  navigate("/login?role=doctor");
                });
            }}
            className="rounded-full p-2 text-white/55 transition-colors hover:bg-white/10 hover:text-white"
          >
            <LogOut className="size-4" aria-hidden />
          </button>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="mx-auto hidden w-full max-w-[1760px] items-center gap-3 px-10 pt-5 lg:flex">
          <p className="flex items-center gap-2 text-[14px] text-foreground/55">
            <Building2 className="size-4" aria-hidden />
            <span className="truncate">{me.branch?.name ?? me.hospital}</span>
            <span aria-hidden className="text-foreground/25">
              /
            </span>
            <span className="font-medium text-foreground">
              {pageName(pathname)}
            </span>
          </p>
          <span className="ml-auto inline-flex items-center gap-2 rounded-full bg-white/80 px-3 py-1.5 text-[13px] font-medium text-foreground/70 shadow-[0_1px_2px_rgb(0_0_0/0.04)] backdrop-blur">
            <span className="relative flex size-2" aria-hidden>
              <span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-500 opacity-50" />
              <span className="relative inline-flex size-2 rounded-full bg-emerald-500" />
            </span>
            Live · refreshes every 10 s
          </span>
          <span
            aria-hidden
            className={cn(
              "relative grid size-10 place-items-center rounded-full bg-white/80 shadow-[0_1px_2px_rgb(0_0_0/0.04)] backdrop-blur",
              alertCount > 0 ? "text-red-600" : "text-foreground/60",
            )}
          >
            <Bell className="size-[18px]" />
            {alertCount > 0 && (
              <span className="absolute -top-0.5 -right-0.5 min-w-[18px] rounded-full bg-red-600 px-1 text-center text-[10.5px] leading-[18px] font-semibold text-white ring-2 ring-[oklch(0.955_0.005_90)]">
                {alertCount}
              </span>
            )}
          </span>
          <Link
            to="/doctor/me"
            aria-label="My profile"
            title="My profile"
            className="grid size-10 place-items-center rounded-full bg-[oklch(0.24_0.04_168)] font-display text-[17px] text-[oklch(0.86_0.1_80)] transition hover:ring-4 hover:ring-[oklch(0.24_0.04_168)]/15"
          >
            {initial}
          </Link>
        </header>
        <main className="mx-auto flex w-full max-w-[1760px] flex-1 flex-col px-4 py-6 sm:px-8 lg:px-10 lg:pt-6 lg:pb-4">
          {/* Real mode: dictation is transcribed on the server. */}
          <VoiceServicesProvider>
            <Outlet />
          </VoiceServicesProvider>
        </main>
        {/* On a phone the sidebar is a top bar: its demo controls, walkthrough and alert
            switch move here, under the page. */}
        {topBar && (
          <section
            aria-label={
              demo ? "Demo controls on this phone" : "Help on this phone"
            }
            className="mx-4 mb-2 flex flex-col gap-2 rounded-2xl bg-white/80 p-3 shadow-[0_1px_2px_rgb(0_0_0/0.04)] backdrop-blur sm:mx-8 lg:hidden"
          >
            {demo && (
              <div className="grid grid-cols-2 gap-2 [&_button]:h-11 [&_button]:w-full">
                <SimulateDayButton />
                <ResetDemoButton className="[&>*]:w-full [&_span]:not-sr-only" />
              </div>
            )}
            <WalkthroughLink className="h-11 w-full justify-center [&>span]:not-sr-only" />
            <AlertToggle />
          </section>
        )}
        <footer className="px-6 py-5 text-center text-xs text-muted-foreground">
          This app does not replace your doctor. In an emergency, go to the
          nearest hospital.
        </footer>
      </div>
      <Toaster />
    </div>
  );
}
