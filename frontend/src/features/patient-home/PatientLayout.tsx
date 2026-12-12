import { useQuery } from "@tanstack/react-query";
import { Phone, RotateCcw, WifiOff } from "lucide-react";
import { useEffect } from "react";
import { Outlet, useParams } from "react-router-dom";
import { ApiError, getSystemStatus } from "@/shared/api/client";
import { ErrorBoundary } from "@/shared/ErrorBoundary";
import { useI18n } from "@/shared/i18n";
import { textDir } from "@/shared/languages";
import { rememberPatientLink } from "@/shared/pwa";
import { Button } from "@/shared/ui/button";
import { PageSkeleton } from "@/shared/ui/skeleton";
import { VoiceServicesProvider } from "@/shared/VoiceServicesProvider";
import { LanguageSwitcher } from "./LanguageSwitcher";
import { PatientNav } from "./PatientNav";
import { type PatientContext, uiLang, usePatientHome } from "./usePatient";

/**
 * Patient and carer shell, laid out like a phone app: a slim header with the hospital's Call
 * button (always visible, never cut off), the screen, and a bottom tab bar with a big Speak
 * button. Big text, and the emergency disclaimer in the patient's language.
 */
export function PatientLayout() {
  const { token = "" } = useParams();
  const home = usePatientHome(token);
  // A reminder notification opens this link when tapped (kept in the service worker only).
  useEffect(() => {
    if (home.data) rememberPatientLink(`/p/${token}`);
  }, [home.data, token]);
  const lang = uiLang(
    home.data?.ui_language ??
      home.data?.language ??
      (home.error instanceof ApiError ? (home.error.details as { language?: string } | null)?.language : undefined) ??
      undefined,
  );
  const { t } = useI18n(lang);
  const phone = home.data?.hospital.phone;
  const status = useQuery({
    queryKey: ["system-status"],
    queryFn: getSystemStatus,
    staleTime: 60_000,
  });
  // Real speech was asked for but is not available (no key, or down): browser speech instead.
  const basicVoice =
    status.data?.mode === "real" &&
    status.data.providers.some((p) => (p.kind === "stt" || p.kind === "tts") && p.mode === "demo");
  const linkInvalid = home.error instanceof ApiError && home.error.code === "link_invalid";
  // A closed care episode: a calm screen in the patient's language with the hospital's number.
  const closed = home.error instanceof ApiError && home.error.code === "care_closed";
  const closedInfo = (closed ? (home.error as ApiError).details : null) as {
    hospital_phone?: string | null;
    hospital_name?: string | null;
    language?: string | null;
  } | null;

  return (
    <VoiceServicesProvider token={token}>
      <div lang={lang} dir={textDir(lang)} className="relative mx-auto flex min-h-svh w-full max-w-xl flex-col text-lg">
        <div aria-hidden className="fixed inset-0 -z-10 bg-[oklch(0.955_0.005_90)]" />
        <header className="sticky top-0 z-20 flex items-center gap-2 bg-[oklch(0.955_0.005_90)]/90 px-4 py-2.5 backdrop-blur-xl">
          <img src="/favicon.svg" alt="" className="size-8 shrink-0" />
          <span className="min-w-0 flex-1 truncate text-[15px] font-medium leading-tight">
            {home.data?.hospital.name ?? "CareVoice"}
          </span>
          {home.data && <LanguageSwitcher token={token} lang={lang} />}
          {phone && (
            <Button asChild size="lg" variant="destructive" className="shrink-0 rounded-full px-3.5 sm:px-5">
              <a href={`tel:${phone.replace(/\s/g, "")}`}>
                <Phone className="size-5" aria-hidden />
                {/* Long in some languages: on a phone the red phone icon carries it. */}
                <span className="sr-only sm:not-sr-only">{t("common.call_hospital")}</span>
              </a>
            </Button>
          )}
        </header>
        {phone && home.data?.hospital.demo_number && (
          <p className="-mt-1 self-end px-1 text-[12.5px] text-foreground/65">
            {t("common.demo_number")}: {phone}
          </p>
        )}

        {basicVoice && (
          <p role="status" className="bg-amber-100 px-4 py-2 text-center text-sm text-amber-900">
            {t("common.basic_voice")}
          </p>
        )}

        <main className="flex flex-1 flex-col gap-4 px-4 pt-4 pb-8">
          {home.isPending && <PageSkeleton label={t("patient.loading")} />}
          {closed && (
            <div
              role="status"
              className="flex flex-col items-start gap-4 rounded-[22px] bg-white p-6 shadow-[0_1px_2px_rgb(0_0_0/0.04)]"
            >
              <p className="text-[19px] leading-snug font-medium">{t("patient.care_closed")}</p>
              {closedInfo?.hospital_phone && (
                <Button asChild size="lg" variant="destructive" className="h-14 w-full rounded-full text-[17px]">
                  <a href={`tel:${closedInfo.hospital_phone.replace(/\s/g, "")}`}>
                    <Phone className="size-5" aria-hidden /> {t("common.call_hospital")}
                    {closedInfo.hospital_name ? ` · ${closedInfo.hospital_name}` : ""}
                  </a>
                </Button>
              )}
            </div>
          )}
          {home.isError && !home.data && !closed && (
            <div role="alert" className="flex flex-col items-start gap-3 rounded-2xl bg-amber-50 p-5 text-amber-900">
              {linkInvalid ? (
                <p>{t("patient.link_invalid")}</p>
              ) : (
                <>
                  <p className="flex items-start gap-2">
                    <WifiOff className="mt-1 size-5 shrink-0" aria-hidden /> {t("patient.network_error")}
                  </p>
                  <Button variant="outline" size="lg" onClick={() => void home.refetch()}>
                    <RotateCcw aria-hidden /> {t("common.retry")}
                  </Button>
                </>
              )}
            </div>
          )}
          {home.data && (
            <ErrorBoundary message={t("common.error")} retryLabel={t("common.retry")}>
              <Outlet context={{ token, home: home.data, lang } satisfies PatientContext} />
            </ErrorBoundary>
          )}
        </main>

        <footer
          className={
            home.data
              ? "px-4 pb-32 text-center text-sm text-muted-foreground"
              : "px-4 pb-6 text-center text-sm text-muted-foreground"
          }
        >
          {t("common.disclaimer")}
        </footer>
        {home.data && <PatientNav token={token} lang={lang} />}
      </div>
    </VoiceServicesProvider>
  );
}
