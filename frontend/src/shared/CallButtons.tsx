import { Phone } from "lucide-react";
import type { Schemas } from "@/shared/api/client";
import { cn } from "@/shared/lib/utils";

type Contact = Schemas["Contact"];

function label(c: Contact): string {
  return c.relation === "patient" ? `Call ${c.name}` : `Call ${c.name} (${c.relation})`;
}

/** One tap to call the patient or a carer (tel: links open the phone's dialler). */
export function CallButtons({
  contacts = [],
  urgent = false,
  className,
}: {
  contacts?: Contact[];
  urgent?: boolean;
  className?: string;
}) {
  if (contacts.length === 0) {
    return <p className={cn("text-[14px] text-muted-foreground", className)}>No phone number on file for this patient.</p>;
  }
  return (
    <ul aria-label="Call" className={cn("flex flex-wrap gap-2", className)}>
      {contacts.map((c, i) => (
        <li key={`${c.phone}-${c.name}`}>
          <a
            href={`tel:${c.phone.replace(/\s/g, "")}`}
            className={cn(
              "inline-flex min-h-10 max-w-full flex-wrap items-center gap-x-2 rounded-full px-4 py-1.5 text-[14px] font-semibold transition-colors",
              urgent && i === 0
                ? "bg-red-600 text-white shadow-[0_8px_20px_-8px_rgb(220_38_38/0.6)] hover:bg-red-700"
                : "border border-black/10 bg-white/80 text-foreground hover:bg-white",
            )}
          >
            <Phone className="size-4" aria-hidden /> {label(c)}
            <span className="font-normal tabular-nums opacity-75">{c.phone}</span>
          </a>
        </li>
      ))}
    </ul>
  );
}
