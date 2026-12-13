import { FileText } from "lucide-react";

import type { Schemas } from "@/shared/api/client";

type Page = Schemas["PagePhoto"];

/** The photographed pages of a discharge summary, numbered. Tap a page to open it full size. */
export function SummaryPages({
  pages,
  urlOf,
  label,
}: {
  pages: Page[];
  urlOf: (postId: string) => string;
  label: string;
}) {
  return (
    <ul aria-label={label} className="grid grid-cols-3 gap-2 sm:grid-cols-4">
      {pages.map((p) => (
        <li key={p.id}>
          <a
            href={urlOf(p.id)}
            target="_blank"
            rel="noreferrer"
            aria-label={`${label}, ${p.n}`}
            className="relative block aspect-[3/4] overflow-hidden rounded-xl border border-black/10 bg-[oklch(0.96_0.01_150)] focus-visible:ring-2 focus-visible:ring-primary/40 focus-visible:outline-none"
          >
            {p.content_type.startsWith("image/") ? (
              <img
                src={urlOf(p.id)}
                alt=""
                loading="lazy"
                className="size-full object-cover"
              />
            ) : (
              <span className="flex size-full items-center justify-center">
                <FileText className="size-8 text-foreground/50" aria-hidden />
              </span>
            )}
            <span className="absolute bottom-1.5 left-1.5 rounded-full bg-white/95 px-2 py-0.5 text-[12px] font-semibold shadow-sm">
              {p.n}
            </span>
          </a>
        </li>
      ))}
    </ul>
  );
}
