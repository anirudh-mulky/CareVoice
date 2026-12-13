import { Check, X } from "lucide-react";
import {
  type FocusEvent,
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useId,
  useState,
} from "react";
import { createPortal } from "react-dom";

import { useIsPhone } from "@/shared/hooks/useIsPhone";
import { Button } from "@/shared/ui/button";

type Field = HTMLInputElement | HTMLTextAreaElement;
const TYPES = new Set([
  "text",
  "number",
  "date",
  "datetime-local",
  "tel",
  "email",
  "",
]);

/** A field worth opening big: typed text, not a file, tick box or menu, and not locked. */
function zoomable(el: EventTarget | null): el is Field {
  if (!(el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement))
    return false;
  if (el.disabled || el.readOnly || el.closest("[data-zoom-sheet]"))
    return false;
  return el instanceof HTMLTextAreaElement || TYPES.has(el.type);
}

function labelOf(el: Field): string {
  const text =
    el.labels?.[0]?.textContent ??
    el.getAttribute("aria-label") ??
    el.getAttribute("placeholder") ??
    "";
  return text.trim() || "Edit";
}

/** Put a value into a field the way typing would, so React's onChange and onBlur both run. */
function typeInto(el: Field, value: string) {
  const proto =
    el instanceof HTMLTextAreaElement ? HTMLTextAreaElement : HTMLInputElement;
  Object.getOwnPropertyDescriptor(proto.prototype, "value")?.set?.call(
    el,
    value,
  );
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
  el.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
}

type Open = { el: Field; id: string; label: string; value: string };

/**
 * On a phone, tapping a field opens it full screen with large text, so the doctor can read
 * and fix what was read from the photos. Saving writes the value back into the real field.
 * On a larger screen it does nothing and the fields work as usual.
 */
export function PhoneZoom({ children }: { children: ReactNode }) {
  const phone = useIsPhone();
  const [open, setOpen] = useState<Open | null>(null);

  const onFocus = (e: FocusEvent<HTMLDivElement>) => {
    if (!phone || open || !zoomable(e.target)) return;
    const el = e.target;
    setOpen({ el, id: el.id, label: labelOf(el), value: el.value });
    el.blur(); // the sheet takes over; the field itself must not keep the keyboard
  };

  const save = (value: string) => {
    if (!open) return;
    const el = open.el.isConnected
      ? open.el
      : (document.getElementById(open.id) as Field | null);
    setOpen(null);
    if (el && value !== el.value) typeInto(el, value);
  };

  return (
    <div onFocusCapture={onFocus}>
      {children}
      {open &&
        createPortal(
          <ZoomSheet
            open={open}
            onSave={save}
            onCancel={() => setOpen(null)}
          />,
          document.body,
        )}
    </div>
  );
}

function ZoomSheet({
  open,
  onSave,
  onCancel,
}: {
  open: Open;
  onSave: (value: string) => void;
  onCancel: () => void;
}) {
  const [value, setValue] = useState(open.value);
  const titleId = useId();
  const multiline = open.el instanceof HTMLTextAreaElement;
  const type =
    open.el instanceof HTMLInputElement ? open.el.type || "text" : "text";
  const short =
    type === "number" || type === "date" || type === "datetime-local";

  useEffect(() => {
    const before = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = before;
    };
  }, []);

  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape") onCancel();
    if (e.key === "Enter" && !multiline && !e.shiftKey) {
      e.preventDefault();
      onSave(value);
    }
  };

  const fieldClass =
    "w-full rounded-2xl border-2 border-primary/40 bg-white px-4 py-3 text-[20px] leading-relaxed outline-none focus:border-primary";

  return (
    <div
      data-zoom-sheet
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      className="fixed inset-0 z-[70] flex flex-col bg-[oklch(0.985_0.004_90)] pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]"
      onKeyDown={onKey}
    >
      <div className="flex items-center justify-between gap-3 border-b border-black/[0.06] px-4 py-3">
        <h2 id={titleId} className="text-[17px] font-semibold">
          {open.label}
        </h2>
        <button
          type="button"
          onClick={onCancel}
          className="inline-flex h-10 items-center gap-1 rounded-full px-3 text-[15px] font-medium text-foreground/70"
        >
          <X className="size-4" aria-hidden /> Cancel
        </button>
      </div>
      <div className="flex flex-1 flex-col gap-2 overflow-auto p-4">
        {multiline || !short ? (
          <textarea
            aria-label={open.label}
            autoFocus
            value={value}
            rows={multiline ? 10 : 3}
            onFocus={(e) => {
              const end = e.currentTarget.value.length;
              e.currentTarget.setSelectionRange(end, end);
            }}
            onChange={(e) => setValue(e.target.value)}
            className={`${fieldClass} resize-none ${multiline ? "min-h-40 flex-1" : ""}`}
          />
        ) : (
          <input
            aria-label={open.label}
            autoFocus
            type={type}
            inputMode={type === "number" ? "decimal" : undefined}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            className={`${fieldClass} h-16`}
          />
        )}
        {multiline && (
          <p className="text-[13.5px] text-foreground/55">
            One item per line where it is a list.
          </p>
        )}
      </div>
      <div className="border-t border-black/[0.06] p-3">
        <Button
          type="button"
          className="h-12 w-full rounded-full text-[16px]"
          onClick={() => onSave(multiline ? value : value.replace(/\n+/g, " "))}
        >
          <Check aria-hidden /> Save
        </Button>
      </div>
    </div>
  );
}
