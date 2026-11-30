import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  CalendarCheck,
  Check,
  CheckCircle2,
  ChevronRight,
  ClipboardList,
  Mail,
  MessageCircleQuestion,
  Mic,
  Phone,
  Pill,
  Siren,
  ThumbsUp,
  X,
  XCircle,
} from "lucide-react";
import type { ComponentType, ReactNode } from "react";
import { Link } from "react-router-dom";
import { AudioPlayer } from "@/shared/AudioPlayer";
import { useI18n } from "@/shared/i18n";
import { Button } from "@/shared/ui/button";
import { Waveform } from "@/shared/Waveform";
import { getMessages, markPlayed } from "./api";
import { TodayReminders } from "./TodayReminders";
import { uiLang, usePatient } from "./usePatient";

type Icon = ComponentType<{ className?: string }>;

/** One part of the care card sheet: a plain heading over its content, divided by thin rules. */
function Part({ title, icon: Icon, children }: { title: string; icon: Icon; children: ReactNode }) {
  return (
    <section className="px-5 py-5">
      <h2 className="mb-3 flex items-center gap-2 text-lg font-semibold">
        <Icon className="size-5 shrink-0 text-muted-foreground" aria-hidden />
        {title}
      </h2>
      {children}
    </section>
  );
}

function List({ items, icon: Icon, tone }: { items: string[]; icon: Icon; tone: string }) {
  return (
    <ul className="space-y-2.5">
      {items.map((item) => (
        <li key={item} className="flex gap-3">
          <Icon className={`mt-1 size-5 shrink-0 ${tone}`} aria-hidden />
          <span>{item}</span>
        </li>
      ))}
    </ul>
  );
}

/**
 * Patient home. Safety first: an alert, the doctor's new message and the warning signs come
 * before anything else; then what to do today; then the full care card as one readable sheet.
 */
export function PatientHomePage() {
  const { token, home, lang } = usePatient();
  const { t } = useI18n(lang);
  const card = home.card;
  // Card content is spoken in the card's own language (English when not yet translated).
  const cardLang = uiLang(card.language);
  const messages = useQuery({ queryKey: ["patient-messages", token], queryFn: () => getMessages(token) });
  const careNote = messages.data?.filter((m) => m.kind === "instructions").at(-1);
  const safety = home.status === "alert" ? messages.data?.filter((m) => m.kind === "safety").at(-1) : undefined;
  const lastFromTeam = messages.data?.filter((m) => m.direction === "to_patient").at(-1);
  const doctorNote =
    lastFromTeam && (lastFromTeam.kind === "remedy" || lastFromTeam.kind === "doctor_reply") && !lastFromTeam.played_at
      ? lastFromTeam
      : undefined;
  const redFlagsSpeech = [card.red_flags_title, ...card.red_flags].join(". ");
  const phone = home.hospital.phone;

  return (
    <>
      <div className="pt-1">
        <p className="glass inline-flex items-center gap-2 rounded-full px-3 py-1 text-sm text-muted-foreground">
          <span className="size-2 rounded-full bg-emerald-500 shadow-[0_0_0_3px_rgb(16_185_129/0.2)]" aria-hidden />
          {t("patient.day", { day: home.recovery_day })}
        </p>
        <h1 className="mt-3 font-display text-[44px] leading-[1.02] font-medium tracking-tight">{home.patient_name}</h1>
        {home.viewer.type === "carer" && (
          <p className="mt-3 text-base text-muted-foreground">{t("patient.carer_view", { patient: home.patient_name })}</p>
        )}
      </div>
      {(!card.translated || card.partly_translated) && (
        <p role="note" className="rounded-xl bg-amber-50 px-4 py-3 text-base text-amber-900 ring-1 ring-amber-200">
          {t(card.translated ? "patient.partly_translated" : "patient.not_translated")}
        </p>
      )}

      {home.status === "alert" && (
        <section role="alert" className="flex flex-col gap-4 rounded-3xl bg-gradient-to-br from-red-600 to-red-800 p-5 text-white shadow-[0_20px_44px_-18px_rgb(185_28_28/0.6)]">
          <h2 className="flex items-start gap-3 text-xl font-semibold">
            <Siren className="mt-0.5 size-6 shrink-0" aria-hidden /> {t("patient.alert_title")}
          </h2>
          {safety && (
            <>
              <p className="text-white/90">{safety.text}</p>
              <AudioPlayer
                text={safety.text}
                lang={lang}
                look="outline"
                className="[&_button]:border-white/40 [&_button]:bg-white/10 [&_button]:text-white [&_button:hover]:bg-white/20"
                onPlayed={() => void markPlayed(token, safety.id)}
              />
            </>
          )}
          {phone && (
            <Button asChild size="lg" className="min-h-14 rounded-full bg-white text-lg text-red-800 hover:bg-red-50">
              <a href={`tel:${phone.replace(/\s/g, "")}`}>
                <Phone className="size-5" aria-hidden /> {t("common.call_hospital")}
              </a>
            </Button>
          )}
        </section>
      )}
      {doctorNote && (
        <Link
          to={`/p/${token}/chat`}
          className="glass-strong flex items-center gap-3 rounded-3xl px-4 py-4 font-semibold text-accent-foreground ring-1 ring-primary/25"
        >
          <Mail className="size-6 shrink-0" aria-hidden />
          <span className="flex-1">{t("patient.new_message")}</span>
          <span className="text-sm underline underline-offset-4">{t("patient.open_messages")}</span>
        </Link>
      )}

      <section aria-labelledby="red-flags" className="rounded-3xl border-l-[6px] border-red-600 bg-red-50/90 p-5 shadow-[0_18px_40px_-20px_rgb(185_28_28/0.35)] ring-1 ring-red-100 backdrop-blur-md">
        <h2 id="red-flags" className="mb-4 flex items-start gap-3 text-xl font-semibold text-red-900">
          <AlertTriangle className="mt-0.5 size-6 shrink-0 text-red-600" aria-hidden />
          {card.red_flags_title}
        </h2>
        <ul className="mb-5 space-y-3 text-red-950">
          {card.red_flags.map((flag) => (
            <li key={flag} className="flex gap-3">
              <span className="mt-2.5 size-2 shrink-0 rounded-full bg-red-600" aria-hidden />
              {flag}
            </li>
          ))}
        </ul>
        <AudioPlayer text={redFlagsSpeech} lang={cardLang} labelLang={lang} look="outline" className="[&_button]:border-red-200 [&_button]:text-red-900" />
        <span className="sr-only">{t("patient.listen_red_flags")}</span>
      </section>

      <Link
        to={`/p/${token}/report`}
        className="glow-primary relative flex items-center gap-4 overflow-hidden rounded-3xl bg-gradient-to-br from-[oklch(0.46_0.075_163)] via-primary to-[oklch(0.32_0.05_170)] p-4 text-primary-foreground transition-transform active:scale-[0.99]"
      >
        <span className="flex size-14 shrink-0 items-center justify-center rounded-full bg-white/15 ring-1 ring-white/25">
          <Mic className="size-7" aria-hidden />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-xl font-semibold">{t("patient.speak_title")}</span>
          <span className="block text-base text-primary-foreground/80">{t("patient.speak_hint")}</span>
        </span>
        <Waveform bars={5} className="h-8 shrink-0 text-white/40" />
        <ChevronRight className="size-6 shrink-0 opacity-80" aria-hidden />
        <span className="sr-only">{t("patient.speak_now")}</span>
      </Link>

      <TodayReminders token={token} lang={lang} />

      {home.status === "sent" && (
        <section className="flex flex-col gap-3 glass-strong rounded-3xl p-5">
          <h2 className="flex items-start gap-3 text-xl font-semibold">
            <MessageCircleQuestion className="mt-0.5 size-6 shrink-0 text-primary" aria-hidden />
            {t("teachback.title")}
          </h2>
          <p className="text-muted-foreground">{t("teachback.home_hint")}</p>
          <Button asChild size="lg" className="min-h-12 w-full rounded-full text-lg sm:w-fit">
            <Link to={`/p/${token}/teachback`}>{t("teachback.start")}</Link>
          </Button>
        </section>
      )}
      {home.status === "understood" && (
        <p className="flex items-center gap-3 rounded-2xl bg-emerald-50 px-5 py-4 text-emerald-900 ring-1 ring-emerald-200">
          <CheckCircle2 className="size-6 shrink-0" aria-hidden /> {t("teachback.understood")}
        </p>
      )}

      <div className="divide-y divide-black/5 overflow-hidden glass-strong rounded-3xl">
        {careNote && (
          <div className="flex flex-col gap-3 bg-gradient-to-br from-accent/80 to-white/40 px-5 py-5">
            <p className="font-semibold">{t("patient.listen_all")}</p>
            <AudioPlayer
              text={careNote.text}
              lang={uiLang(careNote.language)}
              labelLang={lang}
              src={careNote.audio_url}
              onPlayed={() => void markPlayed(token, careNote.id)}
            />
          </div>
        )}

        {card.medicines.length > 0 && (
          <Part title={card.labels.medicines} icon={Pill}>
            <ul className="space-y-3">
              {card.medicines.map((m) => (
                <li key={m.name}>
                  <p className="font-semibold" lang="en">
                    {m.name}
                  </p>
                  <p className="text-muted-foreground">{m.instructions}</p>
                </li>
              ))}
            </ul>
          </Part>
        )}
        {card.dos.length > 0 && (
          <Part title={card.labels.do} icon={ThumbsUp}>
            <List items={card.dos} icon={Check} tone="text-emerald-600" />
          </Part>
        )}
        {card.donts.length > 0 && (
          <Part title={card.labels.dont} icon={XCircle}>
            <List items={card.donts} icon={X} tone="text-red-600" />
          </Part>
        )}
        {card.extras.length > 0 && (
          <Part title={card.labels.extras} icon={ClipboardList}>
            <ul className="space-y-2.5">
              {card.extras.map((e) => (
                <li key={e.text}>
                  <span lang={e.translated ? lang : "en"}>{e.text}</span>
                  {!e.translated && (
                    <span className="block text-sm text-muted-foreground">{t("patient.extra_not_translated")}</span>
                  )}
                </li>
              ))}
            </ul>
          </Part>
        )}
        {card.follow_up && (
          <div className="flex items-center gap-4 px-5 py-5">
            <CalendarCheck className="size-6 shrink-0 text-primary" aria-hidden />
            <p>
              <span className="block text-sm text-muted-foreground">{t("patient.follow_up")}</span>
              <span className="font-semibold">{card.follow_up}</span>
            </p>
          </div>
        )}
      </div>
    </>
  );
}
