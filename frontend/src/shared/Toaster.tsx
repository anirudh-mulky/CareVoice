import { CheckCircle2, Info, TriangleAlert, X } from "lucide-react";
import { useEffect, useState } from "react";
import { cn } from "@/shared/lib/utils";
import { carried, listeners, type Toast } from "./toast";

const SHOW_MS = 5000;

const ICONS = { success: CheckCircle2, info: Info, error: TriangleAlert };
const TONES = {
  success: "border-emerald-200 bg-emerald-50 text-emerald-950",
  info: "border-border bg-card text-foreground",
  error: "border-red-200 bg-red-50 text-red-950",
};

/** Where pop-up messages appear: bottom right on desktop, bottom on phones. */
export function Toaster() {
  const [items, setItems] = useState<Toast[]>([]);

  useEffect(() => {
    const add = (item: Toast) => {
      setItems((current) => [...current.slice(-2), item]);
      setTimeout(() => setItems((current) => current.filter((t) => t.id !== item.id)), SHOW_MS);
    };
    listeners.add(add);
    // A message held for this screen (e.g. "Welcome" after signing in), shown once.
    const flush = setTimeout(() => carried.splice(0).forEach(add), 0);
    return () => {
      clearTimeout(flush);
      listeners.delete(add);
    };
  }, []);

  return (
    <div
      role="region"
      aria-label="Notifications"
      aria-live="polite"
      className="pointer-events-none fixed inset-x-4 bottom-4 z-50 flex flex-col items-end gap-2 sm:inset-x-auto sm:right-6 sm:bottom-6 sm:w-96"
    >
      {items.map((item) => {
        const Icon = ICONS[item.tone];
        return (
          <div
            key={item.id}
            className={cn(
              "pointer-events-auto flex w-full items-start gap-3 rounded-xl border px-4 py-3 text-sm shadow-lg animate-in fade-in slide-in-from-bottom-2",
              TONES[item.tone],
            )}
          >
            <Icon className="mt-0.5 size-4 shrink-0" aria-hidden />
            <p className="flex-1">{item.text}</p>
            <button
              type="button"
              aria-label="Dismiss"
              onClick={() => setItems((current) => current.filter((t) => t.id !== item.id))}
              className="rounded p-0.5 opacity-60 hover:opacity-100"
            >
              <X className="size-4" aria-hidden />
            </button>
          </div>
        );
      })}
    </div>
  );
}
