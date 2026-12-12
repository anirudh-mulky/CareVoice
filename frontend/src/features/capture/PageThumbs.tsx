import { AlertCircle, CheckCircle2, FileText, Loader2 } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/shared/lib/utils";
import { type Page, pageUrl } from "./api";

/** The pages of an upload in order, as thumbnails with their reading status. */
export function PageThumbs({
  uploadId,
  pages,
  reading,
  actions,
  className,
}: {
  uploadId: string;
  pages: Page[];
  reading?: boolean;
  actions?: (page: Page) => ReactNode;
  className?: string;
}) {
  return (
    <ol
      aria-label="Pages"
      className={cn("grid grid-cols-2 gap-3 sm:grid-cols-3", className)}
    >
      {pages.map((page) => (
        <li
          key={page.id}
          className="flex flex-col overflow-hidden rounded-2xl bg-white ring-1 ring-black/[0.06]"
        >
          <div className="relative aspect-[3/4] bg-[oklch(0.96_0.01_150)]">
            {page.kind === "image" && page.has_file ? (
              <img
                src={pageUrl(uploadId, page)}
                alt={`Page ${page.n}`}
                className="size-full object-cover"
                loading="lazy"
              />
            ) : (
              <div className="flex size-full flex-col items-center justify-center gap-1 text-foreground/50">
                <FileText className="size-8" aria-hidden />
                <span className="text-[12px]">
                  {page.kind === "pdf"
                    ? "PDF"
                    : page.has_file
                      ? "Page"
                      : "Photo deleted"}
                </span>
              </div>
            )}
            <span className="absolute top-2 left-2 rounded-full bg-[oklch(0.24_0.04_168)] px-2.5 py-0.5 text-[12.5px] font-semibold text-white tabular-nums">
              {page.n}
            </span>
            <span className="absolute top-2 right-2">
              {page.status === "read" ? (
                <CheckCircle2
                  className="size-6 rounded-full bg-white text-emerald-600"
                  aria-label="Read"
                />
              ) : page.status === "failed" ? (
                <AlertCircle
                  className="size-6 rounded-full bg-white text-red-600"
                  aria-label="Could not be read"
                />
              ) : reading ? (
                <Loader2
                  className="size-6 animate-spin rounded-full bg-white p-0.5 text-foreground/60"
                  aria-label="Reading"
                />
              ) : null}
            </span>
          </div>
          {page.error && (
            <p className="px-2.5 pt-2 text-[12.5px] leading-snug text-red-700">
              {page.error}
            </p>
          )}
          {actions && (
            <div className="mt-auto flex gap-1 p-1.5">{actions(page)}</div>
          )}
        </li>
      ))}
    </ol>
  );
}
