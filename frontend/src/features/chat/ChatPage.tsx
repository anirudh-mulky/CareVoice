import { useQuery } from "@tanstack/react-query";
import { ArrowRight, MessageCircle } from "lucide-react";
import { Link } from "react-router-dom";
import { getMessages, markPlayed } from "@/features/patient-home/api";
import { usePatient } from "@/features/patient-home/usePatient";
import { AudioPlayer } from "@/shared/AudioPlayer";
import { useI18n } from "@/shared/i18n";
import { LANGUAGES, isLang } from "@/shared/languages";
import { cn } from "@/shared/lib/utils";
import { PageSkeleton } from "@/shared/ui/skeleton";

/** WhatsApp-style chat: care-team voice notes on the left, the patient's own words on the right. */
export function ChatPage() {
  const { token, lang } = usePatient();
  const { t } = useI18n(lang);
  const messages = useQuery({
    queryKey: ["patient-messages", token],
    queryFn: () => getMessages(token),
    refetchInterval: 10_000,
  });
  const time = new Intl.DateTimeFormat(`${lang}-IN`, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

  if (messages.isPending) return <PageSkeleton label={t("patient.loading")} blocks={2} />;
  if (!messages.data?.length)
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-4 rounded-[28px] bg-[oklch(0.93_0.03_150)] px-6 py-16 text-center">
        <span className="flex size-16 items-center justify-center rounded-full bg-white shadow-[0_0_0_10px_rgb(255_255_255/0.5)]">
          <MessageCircle className="size-8 text-primary" aria-hidden />
        </span>
        <p className="max-w-[28ch] text-[17px] text-foreground/80">{t("chat.empty")}</p>
      </div>
    );

  return (
    <>
      <h1 className="px-1 pt-2 font-display text-[36px] leading-[1.05] font-medium tracking-[-0.02em]">
        {t("patient.messages")}
      </h1>
      <ol className="flex flex-col gap-3" aria-label={t("patient.messages")}>
        {messages.data.map((m) => {
          const mine = m.direction === "to_doctor";
          const msgLang = isLang(m.language) ? m.language : lang;
          return (
            <li key={m.id} className={cn("flex", mine ? "justify-end" : "justify-start")}>
              <div
                className={cn(
                  "flex max-w-[88%] flex-col gap-3 rounded-[22px] px-4 py-3.5",
                  mine
                    ? "rounded-br-md bg-[oklch(0.3_0.05_166)] text-white"
                    : "rounded-bl-md bg-white shadow-[0_1px_2px_rgb(0_0_0/0.04)]",
                  m.kind === "safety" && "ring-2 ring-red-400",
                )}
              >
                <p
                  className={cn(
                    "flex items-center gap-2 text-[14px] font-semibold",
                    mine ? "text-[oklch(0.86_0.1_80)]" : "text-primary",
                  )}
                >
                  {!mine && <span aria-hidden className="size-2 rounded-full bg-primary" />}
                  {mine ? t("chat.you") : t("chat.care_team")}
                </p>
                {!mine && (
                  <AudioPlayer
                    text={m.text}
                    lang={msgLang}
                    labelLang={lang}
                    src={m.audio_url}
                    onPlayed={() => void markPlayed(token, m.id)}
                  />
                )}
                {/* The care card is long: a short preview here, the full card one tap away. */}
                <p
                  lang={msgLang}
                  className={cn("text-[17px] leading-snug whitespace-pre-line", m.kind === "instructions" && "line-clamp-3")}
                >
                  {m.text}
                </p>
                {m.kind === "instructions" && (
                  <Link
                    to={`/p/${token}`}
                    className="flex min-h-11 items-center justify-center gap-2 rounded-full bg-primary px-4 text-[16px] font-semibold text-primary-foreground"
                  >
                    {t("patient.home")} <ArrowRight className="size-4" aria-hidden />
                  </Link>
                )}
                {!mine && msgLang !== lang && (
                  <p className="text-[13.5px] text-foreground/70">{t("chat.sent_in", { language: LANGUAGES[msgLang].label })}</p>
                )}
                <p className={cn("self-end text-[13px] tabular-nums", mine ? "text-white/75" : "text-foreground/65")}>
                  {time.format(new Date(m.created_at))}
                </p>
              </div>
            </li>
          );
        })}
      </ol>
    </>
  );
}
