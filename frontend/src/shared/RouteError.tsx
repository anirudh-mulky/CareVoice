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
    <div role="alert" className="mx-auto flex min-h-svh max-w-md flex-col items-center justify-center gap-5 px-6 text-center">
      <img src="/favicon.svg" alt="" className="size-12" />
      <div className="flex flex-col gap-2">
        {LANG_CODES.map((code) => (
          <p key={code} lang={code} className={code === "en" ? "text-lg font-semibold" : "text-muted-foreground"}>
            {translate(code, "common.error")}
          </p>
        ))}
      </div>
      <Button size="lg" className="rounded-full px-6" onClick={() => window.location.reload()}>
        <RotateCcw aria-hidden /> {translate("en", "common.retry")}
      </Button>
    </div>
  );
}
