import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  CalendarCheck,
  Check,
  CheckCircle2,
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
import type { Lang } from "@/shared/languages";
import { Button } from "@/shared/ui/button";
import { getMessages, markPlayed } from "./api";
import { PushToggle } from "./PushToggle";
import { TodayReminders } from "./TodayReminders";
import { uiLang, usePatient } from "./usePatient";

type Icon = ComponentType<{ className?: string }>;

/** Lines read one after another: each ends in a full stop so the voice pauses between them. */
function sayAll(lines: string[]): string {
  return lines
    .map((l) => l.trim().replace(/[.।。]+$/u, ""))
    .filter(Boolean)
    .join(". ");
}

type Speech = { text: string; lang: Lang };

/** The doctor's extra lines: translated ones in the patient's voice, any line not translated
 * yet in an English voice (never English words read by an Indian-language voice). */
function extrasSpeech(title: string, extras: { text: string; translated: boolean }[], lang: Lang): Speech[] {
  const native = extras.filter((e) => e.translated || lang === "en").map((e) => e.text);
  const english = extras.filter((e) => !e.translated && lang !== "en").map((e) => e.text);
  const out: Speech[] = [];
  if (native.length) out.push({ text: sayAll([title, ...native]), lang });
  if (english.length) out.push({ text: sayAll(english), lang: "en" });
  return out;
}

/** One group of the care card: a small label above a white card of rows, like a phone settings list.
 * Every group can be heard: its Listen button sits under the rows. */
function Part({
  title,
  icon: Icon,
  tone,
  speech,
  labelLang,
  children,
}: {
  title: string;
  icon: Icon;
  tone: string;
  speech: Speech[];
  labelLang: Lang;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-2.5">
      <h2 className="flex items-center gap-2.5 px-1 text-[17px] font-semibold text-foreground/80">
        <span className={`flex size-7 shrink-0 items-center justify-center rounded-full ${tone}`}>
          <Icon className="size-4" aria-hidden />
        </span>
        {title}
      </h2>
      <div className="overflow-hidden rounded-[22px] bg-white shadow-[0_1px_2px_rgb(0_0_0/0.04)]">
        {children}
        {speech
          .filter((s) => s.text)
          .map((s) => (
            <div key={s.lang} className="border-t border-black/[0.06] px-4 py-3.5">
              <AudioPlayer text={s.text} lang={s.lang} labelLang={labelLang} look="outline" />
            </div>
          ))}
      </div>
    </section>
  );
}

/** Rows with a round mark on the left: a tick for do, a cross for don't. */
function List({ items, icon: Icon, tone }: { items: string[]; icon: Icon; tone: string }) {
  return (
    <ul className="divide-y divide-black/[0.06]">
      {items.map((item) => (
        <li key={item} className="flex items-start gap-3.5 px-4 py-3.5 leading-snug">
          <span className={`mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full ${tone}`}>
            <Icon className="size-3.5 stroke-[3]" aria-hidden />
          </span>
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
      <div className="px-1 pt-2">
        <p className="flex items-center gap-2 text-[15px] font-medium text-foreground/60">
          <span className="size-2 rounded-full bg-emerald-500 shadow-[0_0_0_3px_rgb(16_185_129/0.2)]" aria-hidden />
          {t("patient.day", { day: home.recovery_day })}
        </p>
        <h1 className="mt-1.5 font-display text-[44px] leading-[1.02] font-medium tracking-[-0.02em]">{home.patient_name}</h1>
        {home.viewer.type === "carer" && (
          <p className="mt-2 text-base text-muted-foreground">{t("patient.carer_view", { patient: home.patient_name })}</p>
        )}
      </div>
      {(!card.translated || card.partly_translated) && (
        <p role="note" className="rounded-2xl bg-amber-50 px-4 py-3 text-base text-amber-900 ring-1 ring-amber-200">
          {t(card.translated ? "patient.partly_translated" : "patient.not_translated")}
        </p>
      )}
      {card.translated && !card.partly_translated && card.machine_note && (
        <p
          role="note"
          lang={card.language}
          className="rounded-2xl bg-amber-50 px-4 py-3 text-base text-amber-900 ring-1 ring-amber-200"
        >
          {card.machine_note}
        </p>
      )}

      {home.status === "alert" && (
        <section
          role="alert"
          className="flex flex-col gap-4 rounded-[26px] bg-[oklch(0.5_0.19_27)] p-5 text-white shadow-[0_18px_40px_-18px_oklch(0.5_0.19_27/0.8)]"
        >
          <h2 className="flex items-start gap-3 text-[21px] leading-snug font-semibold">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-white/15">
              <Siren className="size-5" aria-hidden />
            </span>
            {t("patient.alert_title")}
          </h2>
          {!safety && (
            <AudioPlayer
              text={t("patient.alert_title")}
              lang={lang}
              look="outline"
              className="[&_button]:border-white/40 [&_button]:bg-white/10 [&_button]:text-white [&_button:hover]:bg-white/20"
            />
          )}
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
            <Button asChild size="lg" className="min-h-14 w-full rounded-full bg-white text-lg text-red-800 hover:bg-red-50">
              <a href={`tel:${phone.replace(/\s/g, "")}`}>
                <Phone className="size-5" aria-hidden /> {t("common.call_hospital")}
              </a>
            </Button>
          )}
          {phone && home.hospital.demo_number && (
            <p className="text-center text-[13.5px] text-white/85">
              {t("common.demo_number")}: {phone}
            </p>
          )}
        </section>
      )}
      {doctorNote && (
        <Link
          to={`/p/${token}/chat`}
          className="flex items-center gap-3 rounded-[22px] bg-white px-4 py-4 font-semibold shadow-[0_1px_2px_rgb(0_0_0/0.04)] ring-2 ring-primary/30"
        >
          <span className="relative flex size-10 shrink-0 items-center justify-center rounded-full bg-accent text-primary">
            <Mail className="size-5" aria-hidden />
            <span className="absolute -top-0.5 -right-0.5 size-3 rounded-full bg-red-600 ring-2 ring-white" aria-hidden />
          </span>
          <span className="flex-1">{t("patient.new_message")}</span>
          <span className="text-sm text-primary underline underline-offset-4">{t("patient.open_messages")}</span>
        </Link>
      )}

      <section
        aria-labelledby="red-flags"
        className="overflow-hidden rounded-[22px] bg-white shadow-[0_1px_2px_rgb(0_0_0/0.04)] ring-1 ring-red-100"
      >
        <h2
          id="red-flags"
          className="flex items-start gap-3 bg-red-50 px-4 py-4 text-[19px] leading-snug font-semibold text-red-800"
        >
          <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-red-600 text-white">
            <AlertTriangle className="size-[18px]" aria-hidden />
          </span>
          <span className="pt-1">{card.red_flags_title}</span>
        </h2>
        <ul className="divide-y divide-black/[0.06]">
          {card.red_flags.map((flag) => (
            <li key={flag} className="flex items-start gap-3.5 px-4 py-3.5 leading-snug">
              <span className="mt-2 size-2.5 shrink-0 rounded-full bg-red-600" aria-hidden />
              {flag}
            </li>
          ))}
        </ul>
        <div className="border-t border-black/[0.06] px-4 py-3.5">
          <AudioPlayer
            text={redFlagsSpeech}
            lang={cardLang}
            labelLang={lang}
            look="outline"
            className="[&_button]:border-red-200 [&_button]:text-red-900"
          />
          <span className="sr-only">{t("patient.listen_red_flags")}</span>
        </div>
      </section>

      <Link
        to={`/p/${token}/report`}
        className="relative flex flex-col items-start gap-4 overflow-hidden rounded-[26px] bg-[oklch(0.3_0.05_166)] p-5 text-white transition-transform active:scale-[0.99]"
      >
        <span aria-hidden className="absolute -top-10 -right-10 size-36 rounded-full bg-[oklch(0.86_0.1_80)]/25" />
        <span aria-hidden className="absolute -right-4 -bottom-14 size-28 rounded-full bg-[oklch(0.72_0.1_40)]/30" />
        <span className="relative">
          <span className="block text-[22px] leading-tight font-semibold">{t("patient.speak_title")}</span>
          <span className="mt-1.5 block max-w-[30ch] text-[16px] leading-snug text-white/75">{t("patient.speak_hint")}</span>
        </span>
        <span className="relative inline-flex min-h-12 items-center gap-2 rounded-full bg-[oklch(0.86_0.1_80)] py-2 pr-5 pl-2 text-[16px] font-semibold text-[oklch(0.24_0.04_168)]">
          <span className="flex size-9 items-center justify-center rounded-full bg-[oklch(0.24_0.04_168)] text-white">
            <Mic className="size-[18px]" aria-hidden />
          </span>
          {t("patient.speak_now")}
        </span>
      </Link>

      <TodayReminders token={token} lang={lang} />
      <PushToggle token={token} lang={lang} />

      {home.status === "sent" && (
        <section className="flex flex-col gap-3 rounded-[22px] bg-white p-5 shadow-[0_1px_2px_rgb(0_0_0/0.04)]">
          <h2 className="flex items-start gap-3 text-[19px] leading-snug font-semibold">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-accent text-primary">
              <MessageCircleQuestion className="size-[18px]" aria-hidden />
            </span>
            <span className="pt-1">{t("teachback.title")}</span>
          </h2>
          <p className="text-muted-foreground">{t("teachback.home_hint")}</p>
          <AudioPlayer text={sayAll([t("teachback.title"), t("teachback.home_hint")])} lang={lang} look="outline" />
          <Button asChild size="lg" className="min-h-12 w-full rounded-full text-lg sm:w-fit">
            <Link to={`/p/${token}/teachback`}>{t("teachback.start")}</Link>
          </Button>
        </section>
      )}
      {home.status === "understood" && (
        <p className="flex items-center gap-3 rounded-[22px] bg-emerald-50 px-5 py-4 text-emerald-900 ring-1 ring-emerald-200">
          <CheckCircle2 className="size-6 shrink-0" aria-hidden /> {t("teachback.understood")}
        </p>
      )}

      {careNote && (
        <div className="flex flex-col gap-3 rounded-[22px] bg-[oklch(0.93_0.03_150)] px-5 py-5">
          <p className="text-[17px] font-semibold">{t("patient.listen_all")}</p>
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
        <Part
          title={card.labels.medicines}
          icon={Pill}
          tone="bg-sky-100 text-sky-700"
          labelLang={lang}
          speech={[
            {
              text: sayAll([card.labels.medicines, ...card.medicines.map((m) => `${m.name}: ${m.instructions}`)]),
              lang: cardLang,
            },
          ]}
        >
          <ul className="divide-y divide-black/[0.06]">
            {card.medicines.map((m) => (
              <li key={m.name} className="flex items-start gap-3.5 px-4 py-3.5">
                <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl bg-sky-50 text-sky-700">
                  <Pill className="size-[18px]" aria-hidden />
                </span>
                <span className="min-w-0">
                  <span className="block font-semibold leading-snug" lang="en">
                    {m.name}
                  </span>
                  <span className="mt-0.5 block text-[16px] leading-snug text-muted-foreground">{m.instructions}</span>
                </span>
              </li>
            ))}
          </ul>
        </Part>
      )}
      {card.dos.length > 0 && (
        <Part
          title={card.labels.do}
          icon={ThumbsUp}
          tone="bg-emerald-100 text-emerald-700"
          labelLang={lang}
          speech={[{ text: sayAll([card.labels.do, ...card.dos]), lang: cardLang }]}
        >
          <List items={card.dos} icon={Check} tone="bg-emerald-100 text-emerald-700" />
        </Part>
      )}
      {card.donts.length > 0 && (
        <Part
          title={card.labels.dont}
          icon={XCircle}
          tone="bg-red-100 text-red-700"
          labelLang={lang}
          speech={[{ text: sayAll([card.labels.dont, ...card.donts]), lang: cardLang }]}
        >
          <List items={card.donts} icon={X} tone="bg-red-100 text-red-700" />
        </Part>
      )}
      {card.extras.length > 0 && (
        <Part
          title={card.labels.extras}
          icon={ClipboardList}
          tone="bg-amber-100 text-amber-700"
          labelLang={lang}
          speech={extrasSpeech(card.labels.extras, card.extras, lang)}
        >
          <ul className="divide-y divide-black/[0.06]">
            {card.extras.map((e) => (
              <li key={e.text} className="px-4 py-3.5 leading-snug">
                <span lang={e.translated ? lang : "en"}>{e.text}</span>
                {!e.translated && (
                  <span className="mt-0.5 block text-sm text-muted-foreground">{t("patient.extra_not_translated")}</span>
                )}
              </li>
            ))}
          </ul>
        </Part>
      )}
      {card.follow_up && (
        <div className="flex items-center gap-3.5 rounded-[22px] bg-white px-4 py-4 shadow-[0_1px_2px_rgb(0_0_0/0.04)]">
          <span className="flex size-11 shrink-0 flex-col items-center justify-center rounded-xl bg-[oklch(0.86_0.1_80)]/40 text-[oklch(0.35_0.06_70)]">
            <CalendarCheck className="size-5" aria-hidden />
          </span>
          <p className="min-w-0 flex-1">
            <span className="block text-sm text-muted-foreground">{t("patient.follow_up")}</span>
            <span className="font-semibold">{card.follow_up}</span>
          </p>
          <AudioPlayer text={card.follow_up} lang={cardLang} labelLang={lang} look="outline" className="shrink-0" />
        </div>
      )}
    </>
  );
}
