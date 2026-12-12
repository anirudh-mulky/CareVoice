import { useQuery } from "@tanstack/react-query";
import {
  Check,
  Copy,
  ExternalLink,
  HeartHandshake,
  MessageCircle,
  QrCode,
  UserRound,
  X,
} from "lucide-react";
import QRCode from "qrcode";
import { useState } from "react";
import type { PatientLink } from "@/shared/api/client";
import { translate } from "@/shared/i18n";
import { LANGUAGES, isLang } from "@/shared/languages";
import { shareLinks } from "./api";

/** wa.me wants the number with its country code, digits only (+91 98450 12345 -> 919845012345). */
function whatsappUrl(link: PatientLink, full: string): string {
  const lang = isLang(link.language) ? link.language : "en";
  const text = encodeURIComponent(
    translate(lang, "share.message", { url: full }),
  );
  const digits = (link.phone ?? "").replace(/\D/g, "");
  const number = digits.length === 10 ? `91${digits}` : digits;
  return number
    ? `https://wa.me/${number}?text=${text}`
    : `https://wa.me/?text=${text}`;
}

function LinkRow({ link }: { link: PatientLink }) {
  const [copied, setCopied] = useState(false);
  const [qr, setQr] = useState<string | null>(null);
  const full = `${window.location.origin}${link.url}`;
  const who =
    link.recipient_type === "patient"
      ? `${link.name} (patient)`
      : `${link.name} (${link.relation ?? "carer"})`;

  const toggleQr = async () => {
    if (qr) return setQr(null);
    setQr(
      await QRCode.toDataURL(full, {
        margin: 1,
        width: 220,
        color: { dark: "#1f2a26", light: "#ffffff" },
      }),
    );
  };

  const isPatient = link.recipient_type === "patient";
  const iconBtn =
    "inline-flex size-10 items-center justify-center rounded-full text-foreground/70 transition-colors hover:bg-black/[0.05] hover:text-foreground";
  return (
    <li className="flex flex-col gap-3 rounded-2xl bg-white p-3 shadow-[0_1px_2px_rgb(0_0_0/0.05)] ring-1 ring-black/[0.05] sm:p-3.5">
      <div className="flex flex-col gap-3 @xl:flex-row @xl:items-center @xl:justify-between">
        <div className="flex min-w-0 items-center gap-3">
          <span
            aria-hidden
            className={
              isPatient
                ? "flex size-10 shrink-0 items-center justify-center rounded-full bg-primary text-white"
                : "flex size-10 shrink-0 items-center justify-center rounded-full bg-[oklch(0.93_0.06_85)] text-[oklch(0.4_0.07_70)]"
            }
          >
            {isPatient ? (
              <UserRound className="size-5" />
            ) : (
              <HeartHandshake className="size-5" />
            )}
          </span>
          <div className="min-w-0">
            <p className="truncate text-[15px] font-semibold">{who}</p>
            <p className="flex flex-wrap items-center gap-x-2 text-[13.5px] text-foreground/70">
              <span lang={link.language}>
                {isLang(link.language)
                  ? LANGUAGES[link.language].label
                  : link.language}
              </span>
              {link.phone && (
                <>
                  <span aria-hidden>·</span>
                  <span className="tabular-nums">{link.phone}</span>
                </>
              )}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <a
            href={link.url}
            target="_blank"
            rel="noreferrer"
            className={
              isPatient
                ? "inline-flex h-10 items-center gap-1.5 rounded-full bg-primary px-4 text-[14px] font-semibold text-primary-foreground hover:brightness-110"
                : "inline-flex h-10 items-center gap-1.5 rounded-full px-4 text-[14px] font-semibold ring-1 ring-black/10 hover:bg-black/[0.04]"
            }
          >
            <ExternalLink className="size-4" aria-hidden /> Open{" "}
            {isPatient ? "patient" : "carer"} link
          </a>
          <a
            href={whatsappUrl(link, full)}
            target="_blank"
            rel="noreferrer"
            aria-label={`Send ${who} link on WhatsApp`}
            className="inline-flex h-10 items-center gap-1.5 rounded-full bg-[#e7f8ee] px-4 text-[14px] font-semibold text-[#0f6b3a] hover:bg-[#d6f2e1]"
          >
            <MessageCircle className="size-4" aria-hidden /> WhatsApp
          </a>
          <span className="flex items-center rounded-full bg-black/[0.03] p-0.5">
            <button
              type="button"
              className={iconBtn}
              aria-label={
                qr ? `Hide QR code for ${who}` : `Show QR code for ${who}`
              }
              aria-expanded={qr !== null}
              title="QR code"
              onClick={() => void toggleQr()}
            >
              {qr ? (
                <X className="size-4" aria-hidden />
              ) : (
                <QrCode className="size-4" aria-hidden />
              )}
            </button>
            <button
              type="button"
              className={iconBtn}
              aria-label={`Copy ${who} link`}
              title={copied ? "Copied" : "Copy link"}
              onClick={() =>
                void navigator.clipboard?.writeText(full).then(() => {
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1500);
                })
              }
            >
              {copied ? (
                <Check className="size-4 text-emerald-700" aria-hidden />
              ) : (
                <Copy className="size-4" aria-hidden />
              )}
            </button>
          </span>
        </div>
      </div>
      {qr && (
        <div className="flex flex-col items-center gap-4 rounded-xl bg-[oklch(0.965_0.004_90)] p-4 sm:flex-row">
          <img
            src={qr}
            alt={`QR code that opens ${who}'s link`}
            className="size-36 rounded-lg bg-white p-1.5"
          />
          <p className="text-[14.5px] text-foreground/75">
            At the bedside: the patient or carer scans this with their phone
            camera to open their care card.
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
  if (links.isPending)
    return <p className="text-[14px] text-foreground/70">Preparing links…</p>;
  if (links.isError)
    return <p className="text-sm text-destructive">Could not create links.</p>;
  return (
    <ul className="@container flex w-full flex-col gap-2 text-left">
      {links.data.map((l) => (
        <LinkRow key={l.url} link={l} />
      ))}
    </ul>
  );
}
