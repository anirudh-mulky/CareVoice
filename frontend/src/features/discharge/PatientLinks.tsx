import { useQuery } from "@tanstack/react-query";
import { Check, Copy, ExternalLink, MessageCircle, QrCode, X } from "lucide-react";
import QRCode from "qrcode";
import { useState } from "react";
import type { PatientLink } from "@/shared/api/client";
import { translate } from "@/shared/i18n";
import { LANGUAGES, isLang } from "@/shared/languages";
import { Button } from "@/shared/ui/button";
import { shareLinks } from "./api";

/** wa.me wants the number with its country code, digits only (+91 98450 12345 -> 919845012345). */
function whatsappUrl(link: PatientLink, full: string): string {
  const lang = isLang(link.language) ? link.language : "en";
  const text = encodeURIComponent(translate(lang, "share.message", { url: full }));
  const digits = (link.phone ?? "").replace(/\D/g, "");
  const number = digits.length === 10 ? `91${digits}` : digits;
  return number ? `https://wa.me/${number}?text=${text}` : `https://wa.me/?text=${text}`;
}

function LinkRow({ link }: { link: PatientLink }) {
  const [copied, setCopied] = useState(false);
  const [qr, setQr] = useState<string | null>(null);
  const full = `${window.location.origin}${link.url}`;
  const who = link.recipient_type === "patient" ? `${link.name} (patient)` : `${link.name} (${link.relation ?? "carer"})`;

  const toggleQr = async () => {
    if (qr) return setQr(null);
    setQr(await QRCode.toDataURL(full, { margin: 1, width: 220, color: { dark: "#1f2a26", light: "#ffffff" } }));
  };

  return (
    <li className="flex flex-col gap-2 rounded-xl border border-black/10 bg-white/70 px-3 py-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[14px]">
          <span className="font-semibold">{who}</span>{" "}
          <span className="text-muted-foreground">
            · {isLang(link.language) ? LANGUAGES[link.language].label : link.language}
            {link.phone && <span className="tabular-nums"> · {link.phone}</span>}
          </span>
        </span>
        <span className="flex flex-wrap gap-1.5">
          <Button asChild size="sm" variant={link.recipient_type === "patient" ? "default" : "outline"} className="rounded-full">
            <a href={link.url} target="_blank" rel="noreferrer">
              <ExternalLink aria-hidden /> Open {link.recipient_type === "patient" ? "patient" : "carer"} link
            </a>
          </Button>
          <Button asChild size="sm" variant="outline" className="rounded-full">
            <a href={whatsappUrl(link, full)} target="_blank" rel="noreferrer" aria-label={`Send ${who} link on WhatsApp`}>
              <MessageCircle aria-hidden /> WhatsApp
            </a>
          </Button>
          <Button
            size="sm"
            variant="ghost"
            className="rounded-full"
            aria-label={qr ? `Hide QR code for ${who}` : `Show QR code for ${who}`}
            aria-expanded={qr !== null}
            onClick={() => void toggleQr()}
          >
            {qr ? <X aria-hidden /> : <QrCode aria-hidden />}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            className="rounded-full"
            aria-label={`Copy ${who} link`}
            onClick={() =>
              void navigator.clipboard?.writeText(full).then(() => {
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              })
            }
          >
            {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
          </Button>
        </span>
      </div>
      {qr && (
        <div className="flex items-center gap-4 rounded-lg bg-white p-3">
          <img src={qr} alt={`QR code that opens ${who}'s link`} className="size-36" />
          <p className="text-[13.5px] text-muted-foreground">
            At the bedside: the patient or carer scans this with their phone camera to open their care card.
          </p>
        </div>
      )}
    </li>
  );
}

/** Links the hospital sends to the patient and carers (WhatsApp/SMS in production). */
export function PatientLinks({ dischargeId }: { dischargeId: string }) {
  const links = useQuery({
    queryKey: ["links", dischargeId],
    queryFn: () => shareLinks(dischargeId),
    staleTime: Number.POSITIVE_INFINITY,
  });
  if (links.isPending) return <p className="text-sm text-muted-foreground">Preparing links…</p>;
  if (links.isError) return <p className="text-sm text-destructive">Could not create links.</p>;
  return (
    <ul className="flex w-full flex-col gap-2 text-left">
      {links.data.map((l) => (
        <LinkRow key={l.url} link={l} />
      ))}
    </ul>
  );
}
