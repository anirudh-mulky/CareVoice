import { useQueryClient } from "@tanstack/react-query";
import { Check, Languages } from "lucide-react";
import { useState } from "react";
import { useI18n } from "@/shared/i18n";
import { LANG_CODES, LANGUAGES, type Lang } from "@/shared/languages";
import { Button } from "@/shared/ui/button";
import { FieldMic } from "@/shared/FieldMic";
import { changeLanguage } from "./api";

/** Wrong language? Tap yours (23: English and India's 22 scheduled languages), or say it. */
export function LanguageSwitcher({ token, lang }: { token: string; lang: Lang }) {
  const { t } = useI18n(lang);
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState(false);

  const change = async (body: { language?: string; spoken?: string }) => {
    setError(false);
    try {
      await changeLanguage(token, body);
      setOpen(false);
      await queryClient.invalidateQueries({ queryKey: ["patient", token] });
      void queryClient.invalidateQueries({ queryKey: ["patient-reminders", token] });
      void queryClient.invalidateQueries({ queryKey: ["patient-messages", token] });
    } catch {
      setError(true);
    }
  };

  return (
    <>
      <Button
        variant="outline"
        size="lg"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="shrink-0 rounded-full px-3.5 sm:px-5"
      >
        <Languages className="size-5" aria-hidden /> <span className="sr-only sm:not-sr-only">{t("language.switch")}</span>
      </Button>
      {open && (
        <div className="absolute inset-x-0 top-full z-20 flex max-h-[75svh] flex-col gap-4 overflow-y-auto border-b bg-background p-4 shadow-lg">
          <div role="group" aria-label={t("language.switch")} className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {LANG_CODES.map((code) => (
              <Button
                key={code}
                size="lg"
                variant={code === lang ? "default" : "outline"}
                lang={code}
                onClick={() => void change({ language: code })}
              >
                {code === lang && <Check aria-hidden />} {LANGUAGES[code].label}
              </Button>
            ))}
          </div>
          <div className="flex justify-center">
            <FieldMic
              size="lg"
              lang={lang}
              label={t("language.say")}
              text={t("language.say")}
              onValue={(spoken) => void change({ spoken })}
            />
          </div>
          {error && (
            <p role="alert" className="text-amber-900">
              {t("common.error")}
            </p>
          )}
        </div>
      )}
    </>
  );
}
