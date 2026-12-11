import { RotateCcw } from "lucide-react";
import { translate } from "@/shared/i18n";
import { LANG_CODES } from "@/shared/languages";
import { Button } from "@/shared/ui/button";

/**
 * Shown instead of the router's bare error page when a screen cannot load. The patient's
 * language is not known here, so the message is given in every language the app speaks.
 */
export function RouteError() {
  return (
    <div role="alert" className="flex min-h-svh items-center justify-center bg-[oklch(0.955_0.005_90)] px-4">
      <div className="flex w-full max-w-md flex-col items-center gap-5 rounded-[28px] bg-white px-6 py-10 text-center shadow-[0_1px_2px_rgb(0_0_0/0.04)]">
        <img src="/favicon.svg" alt="" className="size-12" />
        <div className="flex flex-col gap-2">
          {LANG_CODES.map((code) => (
            <p key={code} lang={code} className={code === "en" ? "text-[19px] font-semibold" : "text-[16px] text-foreground/75"}>
              {translate(code, "common.error")}
            </p>
          ))}
        </div>
        <Button size="lg" className="px-6" onClick={() => window.location.reload()}>
          <RotateCcw aria-hidden /> {translate("en", "common.retry")}
        </Button>
      </div>
    </div>
  );
}
