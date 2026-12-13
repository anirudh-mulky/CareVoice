import { useQuery } from "@tanstack/react-query";
import { ChevronDown, FileText, Stethoscope } from "lucide-react";
import { useEffect } from "react";
import { usePatient } from "@/features/patient-home/usePatient";
import { AudioPlayer } from "@/shared/AudioPlayer";
import { useI18n } from "@/shared/i18n";
import { isLang } from "@/shared/languages";
import { Button } from "@/shared/ui/button";
import { PageSkeleton } from "@/shared/ui/skeleton";
import { getMyRecords, myFileUrl } from "./api";
import { markSeen } from "./seen";
import { SummaryPages } from "./SummaryPages";

const CARD = "rounded-[22px] bg-white shadow-[0_1px_2px_rgb(0_0_0/0.04)]";

/** The patient's profile: who their doctors are, what they sent, and every hospital stay. */
export function PatientRecordsPage() {
  const { token, lang } = usePatient();
  const { t } = useI18n(lang);
  const records = useQuery({
    queryKey: ["patient-records", token],
    queryFn: () => getMyRecords(token),
    refetchInterval: 10_000,
  });
  const newestPost = records.data?.updates.find((u) => u.source === "post")?.id;
  useEffect(() => {
    if (newestPost) markSeen(token, newestPost);
  }, [token, newestPost]);

  if (records.isPending) return <PageSkeleton label={t("patient.loading")} blocks={2} />;
  if (records.isError) return <p role="alert">{t("patient.network_error")}</p>;
  const { patient_name, uhid, doctors, updates, stays } = records.data;
  const day = new Intl.DateTimeFormat(`${lang}-IN`, { day: "numeric", month: "short", year: "numeric" });
  const spoken = (code: string | null | undefined) => (code && isLang(code) ? code : "en");
  // An older server sends no summary_pages: no photos, never an error.
  const papers = stays.filter((s) => (s.summary_pages ?? []).length > 0);

  return (
    <>
      <div className="px-1 pt-2">
        <h1 className="font-display text-[36px] leading-[1.05] font-medium tracking-[-0.02em]">{t("records.tab")}</h1>
        <p className="mt-1.5 text-[16px] text-muted-foreground">
          {patient_name}
          {uhid && <span lang="en"> · UHID {uhid}</span>}
        </p>
      </div>

      <section aria-labelledby="doctors" className="flex flex-col gap-2.5">
        <h2 id="doctors" className="px-1 text-[17px] font-semibold text-foreground/80">
          {t("records.doctors")}
        </h2>
        <ul className={`${CARD} divide-y divide-black/[0.06]`}>
          {doctors.map((d) => (
            <li key={d.name} className="flex items-start gap-3.5 px-4 py-3.5">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-accent text-primary">
                <Stethoscope className="size-5" aria-hidden />
              </span>
              <span className="min-w-0">
                <span className="block font-semibold leading-snug" lang="en">
                  {d.name}
                </span>
                <span className="block text-[15px] leading-snug text-muted-foreground" lang="en">
                  {[d.specialty, d.qualifications, d.branch].filter(Boolean).join(" · ")}
                </span>
              </span>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="updates" className="flex flex-col gap-2.5">
        <h2 id="updates" className="px-1 text-[17px] font-semibold text-foreground/80">
          {t("records.from_doctor")}
        </h2>
        {updates.length === 0 && <p className={`${CARD} px-4 py-4 text-muted-foreground`}>{t("records.empty")}</p>}
        {updates.map((u) => (
          <article key={u.id} className={`${CARD} flex flex-col gap-3 px-4 py-4`}>
            <p className="text-[14px] text-muted-foreground">
              <time dateTime={u.at}>{day.format(new Date(u.at))}</time> · <span lang="en">{u.doctor}</span>
            </p>
            {u.text && (
              <>
                <p lang={u.language} className="text-[17px] leading-snug whitespace-pre-line">
                  {u.text}
                </p>
                {u.text_en && u.text_en !== u.text && (
                  <p lang="en" className="text-[14.5px] leading-snug text-muted-foreground">
                    {u.text_en}
                  </p>
                )}
                <AudioPlayer text={u.text} lang={spoken(u.language)} labelLang={lang} look="outline" />
              </>
            )}
            {u.file && (
              <Button asChild size="lg" variant="outline" className="min-h-12 w-full justify-start rounded-full">
                <a href={myFileUrl(token, u.id)} target="_blank" rel="noreferrer">
                  <FileText aria-hidden />
                  <span className="min-w-0 truncate">
                    {t("records.open_file")}: <span lang="en">{u.file.name}</span>
                  </span>
                </a>
              </Button>
            )}
          </article>
        ))}
      </section>

      {papers.length > 0 && (
        <section aria-labelledby="papers" className="flex flex-col gap-2.5">
          <h2 id="papers" className="px-1 text-[17px] font-semibold text-foreground/80">
            {t("records.papers")}
          </h2>
          {papers.map((s) => (
            <div key={s.discharge_id} className={`${CARD} flex flex-col gap-3 px-4 py-4`}>
              <p className="text-[15px] text-muted-foreground">
                <span className="font-semibold text-foreground">{s.name}</span> ·{" "}
                {t("records.discharged", { date: day.format(new Date(s.discharged_on)) })}
              </p>
              <SummaryPages pages={s.summary_pages} urlOf={(id) => myFileUrl(token, id)} label={t("records.papers")} />
            </div>
          ))}
        </section>
      )}

      <section aria-labelledby="stays" className="flex flex-col gap-2.5">
        <h2 id="stays" className="px-1 text-[17px] font-semibold text-foreground/80">
          {t("records.stays")}
        </h2>
        {stays.map((s) => (
          <details key={s.discharge_id} className={`${CARD} group px-4 py-4 [&_summary::-webkit-details-marker]:hidden`}>
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3">
              <span className="min-w-0">
                <span className="block font-semibold leading-snug">{s.name}</span>
                <span className="mt-0.5 block text-[15px] text-muted-foreground">
                  {t("records.discharged", { date: day.format(new Date(s.discharged_on)) })} · <span lang="en">{s.doctor}</span>
                </span>
              </span>
              <ChevronDown className="size-5 shrink-0 transition-transform group-open:rotate-180" aria-hidden />
            </summary>
            {s.medicines.length > 0 && (
              <ul className="mt-3 list-disc pl-5 text-[16px]" lang="en">
                {s.medicines.map((m) => (
                  <li key={m}>{m}</li>
                ))}
              </ul>
            )}
            {s.care_card && (
              <p lang={s.care_card_language ?? "en"} className="mt-3 text-[16px] leading-relaxed whitespace-pre-line">
                {s.care_card}
              </p>
            )}
          </details>
        ))}
      </section>
    </>
  );
}
