import { useQuery } from "@tanstack/react-query";
import { FolderHeart, MessageCircle, Mic, ScrollText } from "lucide-react";
import { NavLink, useLocation } from "react-router-dom";
import { getMyRecords } from "@/features/records/api";
import { seenPost } from "@/features/records/seen";
import { useI18n } from "@/shared/i18n";
import type { Lang } from "@/shared/languages";
import { cn } from "@/shared/lib/utils";
import { getMessages } from "./api";

/**
 * The patient's bottom tab bar, like a phone app: care card, a big Speak button in the middle
 * (the main thing a patient does), and messages with a dot when the doctor sent something new.
 */
export function PatientNav({ token, lang }: { token: string; lang: Lang }) {
  const { t } = useI18n(lang);
  const { pathname } = useLocation();
  const messages = useQuery({ queryKey: ["patient-messages", token], queryFn: () => getMessages(token) });
  const unread = (messages.data ?? []).some(
    (m) => m.direction === "to_patient" && (m.kind === "remedy" || m.kind === "doctor_reply") && !m.played_at,
  );
  const records = useQuery({
    queryKey: ["patient-records", token],
    queryFn: () => getMyRecords(token),
    refetchInterval: 30_000,
  });
  const newestPost = records.data?.updates.find((u) => u.source === "post")?.id;
  const newRecord = Boolean(newestPost) && !pathname.endsWith("/records") && seenPost(token) !== newestPost;
  const speaking = pathname.endsWith("/report") || pathname.endsWith("/teachback");

  const tab = (isActive: boolean) =>
    cn(
      "flex min-w-0 flex-1 flex-col items-center gap-1 py-2 text-sm font-medium",
      isActive ? "text-primary" : "text-muted-foreground",
    );

  return (
    <nav
      aria-label={t("patient.home")}
      className="fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-20 mx-auto flex max-w-[34rem] items-end rounded-full bg-white/95 px-2 shadow-[0_12px_32px_-12px_rgb(41_37_30/0.35)] ring-1 ring-black/5 backdrop-blur-xl"
    >
      <NavLink to={`/p/${token}`} end className={({ isActive }) => tab(isActive)}>
        <ScrollText className="size-6" aria-hidden />
        <span className="max-w-full truncate">{t("patient.home")}</span>
      </NavLink>
      <NavLink
        to={`/p/${token}/report`}
        className="flex min-w-0 flex-1 flex-col items-center gap-1 pb-2 text-sm font-semibold text-primary"
      >
        <span
          className={cn(
            "glow-primary -mt-6 flex size-16 items-center justify-center rounded-full bg-gradient-to-br from-[oklch(0.47_0.075_163)] to-[oklch(0.32_0.05_170)] text-primary-foreground ring-4 ring-white/80 transition-transform active:scale-95",
            speaking && "ring-primary/30",
          )}
        >
          <Mic className="size-8" aria-hidden />
        </span>
        <span className="max-w-full truncate">{t("nav.speak")}</span>
      </NavLink>
      <NavLink to={`/p/${token}/chat`} className={({ isActive }) => tab(isActive)}>
        <span className="relative">
          <MessageCircle className="size-6" aria-hidden />
          {unread && (
            <span className="absolute -top-0.5 -right-1 size-3 rounded-full bg-red-600 ring-2 ring-background" aria-hidden />
          )}
        </span>
        <span className="max-w-full truncate">{t("patient.messages")}</span>
      </NavLink>
      <NavLink to={`/p/${token}/records`} className={({ isActive }) => tab(isActive)}>
        <span className="relative">
          <FolderHeart className="size-6" aria-hidden />
          {newRecord && (
            <span className="absolute -top-0.5 -right-1 size-3 rounded-full bg-red-600 ring-2 ring-background" aria-hidden />
          )}
        </span>
        <span className="max-w-full truncate">{t("records.tab")}</span>
      </NavLink>
    </nav>
  );
}
