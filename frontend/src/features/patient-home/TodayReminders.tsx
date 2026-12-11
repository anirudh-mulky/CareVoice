import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BellRing, Check, Clock, Pill } from "lucide-react";
import { useState } from "react";
import type { TodayReminders as TodayData } from "@/shared/api/client";
import { AudioPlayer } from "@/shared/AudioPlayer";
import { useI18n } from "@/shared/i18n";
import type { Lang } from "@/shared/languages";
import { Button } from "@/shared/ui/button";
import { getTodayReminders, markPlayed, markTaken } from "./api";

type Reminder = TodayData["reminders"][number];

function SentReminder({ token, lang, reminder, latest }: { token: string; lang: Lang; reminder: Reminder; latest: boolean }) {
  const queryClient = useQueryClient();
  // Decided once when it first appears: the newest unheard reminder plays by itself, once.
  const [autoPlay] = useState(() => latest && !reminder.played);
  return (
    <AudioPlayer
      text={reminder.text}
      lang={lang}
      autoPlay={autoPlay}
      onPlayed={() => {
        if (!reminder.message_id) return;
        void markPlayed(token, reminder.message_id).then(() =>
          queryClient.invalidateQueries({ queryKey: ["patient-reminders", token] }),
        );
      }}
    />
  );
}

/** Today's reminder on the patient home ("Time for your eye drops"), in their language. */
export function TodayReminders({ token, lang }: { token: string; lang: Lang }) {
  const { t } = useI18n(lang);
  const today = useQuery({
    queryKey: ["patient-reminders", token],
    queryFn: () => getTodayReminders(token),
    refetchInterval: 10_000,
  });
  const queryClient = useQueryClient();
  const shown = today.data?.reminders.filter((r) => r.state === "sent" || r.state === "upcoming") ?? [];
  if (shown.length === 0) return null;
  const latestSent = shown.filter((r) => r.state === "sent").at(-1);
  const taken = (jobId: string) =>
    void markTaken(token, jobId).then(() => queryClient.invalidateQueries({ queryKey: ["patient-reminders", token] }));

  return (
    <section
      aria-labelledby="today-reminder"
      className="flex flex-col gap-4 rounded-[22px] bg-white p-5 shadow-[0_1px_2px_rgb(0_0_0/0.04)]"
    >
      <h2 id="today-reminder" className="flex items-center gap-2 text-xl font-semibold">
        <BellRing className="size-6 shrink-0 text-primary" aria-hidden /> {t("patient.today")}
      </h2>
      {shown.map((r) => (
        <div
          key={r.job_id ?? `${r.time}-${r.message_id ?? "upcoming"}`}
          className="flex flex-col gap-2 border-t border-black/[0.06] pt-4 first-of-type:border-0 first-of-type:pt-0"
        >
          <p className="flex items-center gap-1 text-sm text-muted-foreground">
            {r.kind === "dose" ? <Pill className="size-4" aria-hidden /> : <Clock className="size-4" aria-hidden />}
            {t("patient.reminder_upcoming", { time: r.time })}
          </p>
          <p>{r.text}</p>
          {r.state === "sent" && (
            <SentReminder key={r.message_id} token={token} lang={lang} reminder={r} latest={r === latestSent} />
          )}
          {r.kind === "dose" &&
            r.state === "sent" &&
            r.job_id &&
            (r.taken ? (
              <p className="flex items-center gap-2 text-[16px] font-semibold text-emerald-700">
                <Check className="size-5" aria-hidden /> {t("patient.taken")}
              </p>
            ) : (
              <Button
                size="lg"
                className="h-12 self-start rounded-full px-6 text-[16px]"
                onClick={() => taken(r.job_id as string)}
              >
                <Check aria-hidden /> {t("patient.mark_taken")}
              </Button>
            ))}
        </div>
      ))}
    </section>
  );
}
