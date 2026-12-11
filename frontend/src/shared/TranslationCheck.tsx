import { ShieldAlert } from "lucide-react";
import { LANGUAGES, isLang } from "@/shared/languages";
import { cn } from "@/shared/lib/utils";

export const NOT_CHECKED = "Not yet checked by a native speaker";

const label = (lang: string) => (isLang(lang) ? LANGUAGES[lang].label : lang);

/** Amber note for template translations nobody has checked yet. Shows nothing when all are checked. */
export function UncheckedNote({ languages, className }: { languages: string[]; className?: string }) {
  if (!languages.length) return null;
  return (
    <p
      className={cn(
        "flex items-start gap-2 rounded-2xl bg-amber-50 px-3 py-2 text-[13.5px] leading-snug text-amber-900",
        className,
      )}
    >
      <ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
      <span>
        {NOT_CHECKED}: {languages.map(label).join(", ")}
      </span>
    </p>
  );
}
