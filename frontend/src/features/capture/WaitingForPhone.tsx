import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Check,
  Copy,
  Loader2,
  RotateCcw,
  ScanText,
  Smartphone,
} from "lucide-react";
import QRCode from "qrcode";
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Button } from "@/shared/ui/button";
import {
  createUpload,
  discardUpload,
  getUpload,
  isSettled,
  readPages,
} from "./api";
import { PageThumbs } from "./PageThumbs";

/** The laptop: a QR code for the phone, then the pages as they land, then the record. */
export function WaitingForPhone() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [uploadId, setUploadId] = useState<string | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const started = useRef(false);

  const start = async () => {
    setError(null);
    try {
      const u = await createUpload();
      queryClient.setQueryData(["upload", u.id], u);
      setUploadId(u.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not start.");
    }
  };

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const link = uploadId
    ? `${window.location.origin}/doctor/capture/${uploadId}`
    : "";
  useEffect(() => {
    if (!link) return;
    void QRCode.toDataURL(link, {
      margin: 1,
      width: 240,
      color: { dark: "#1f2a26", light: "#ffffff" },
    }).then(setQr);
  }, [link]);

  const upload = useQuery({
    queryKey: ["upload", uploadId ?? ""],
    queryFn: () => getUpload(uploadId ?? ""),
    enabled: Boolean(uploadId),
    // Ask every 3 s while pages arrive or are read; stop once it settles.
    refetchInterval: (q) => (isSettled(q.state.data) ? false : 3000),
  });
  const u = upload.data;

  useEffect(() => {
    if (u?.status === "ready" && u.record_id)
      navigate(`/doctor/case-records/${u.record_id}`);
  }, [u?.status, u?.record_id, navigate]);

  const read = async () => {
    if (!uploadId) return;
    setError(null);
    try {
      queryClient.setQueryData(["upload", uploadId], await readPages(uploadId));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not start reading.");
    }
  };

  const restart = async () => {
    if (uploadId) await discardUpload(uploadId).catch(() => undefined);
    setUploadId(null);
    setQr(null);
    await start();
  };

  const reading = u?.status === "reading";
  return (
    <section className="grid flex-1 gap-6 rounded-[26px] bg-white p-5 shadow-[0_1px_2px_rgb(0_0_0/0.04)] sm:p-8 lg:grid-cols-[18rem_minmax(0,1fr)]">
      <div className="flex flex-col items-center gap-4 text-center lg:items-start lg:text-left">
        <span className="flex size-11 items-center justify-center rounded-full bg-[oklch(0.93_0.03_150)] text-primary">
          <Smartphone className="size-5" aria-hidden />
        </span>
        <div>
          <h2 className="font-display text-[26px] leading-tight font-medium">
            Snap with your phone
          </h2>
          <p className="mt-1 text-[14.5px] text-foreground/65">
            Scan this with your phone's camera and sign in with the same
            account. Photograph every page of the case sheet and summary; they
            appear here as you go.
          </p>
        </div>
        <div className="flex size-[248px] items-center justify-center rounded-2xl bg-white ring-1 ring-black/[0.08]">
          {qr ? (
            <img
              src={qr}
              alt="QR code to open the capture page on your phone"
              className="size-[240px]"
            />
          ) : (
            <Loader2
              className="size-7 animate-spin text-foreground/40"
              aria-label="Making the QR code"
            />
          )}
        </div>
        {link && (
          <div className="flex w-full items-center gap-2 rounded-xl bg-[oklch(0.97_0.01_150)] p-2 text-left">
            <code
              className="min-w-0 flex-1 truncate text-[12.5px]"
              title={link}
            >
              {link}
            </code>
            <Button
              variant="ghost"
              size="sm"
              className="shrink-0"
              aria-label="Copy the link"
              onClick={() => {
                void navigator.clipboard?.writeText(link);
                setCopied(true);
                window.setTimeout(() => setCopied(false), 1500);
              }}
            >
              {copied ? (
                <Check className="size-4" />
              ) : (
                <Copy className="size-4" />
              )}
            </Button>
          </div>
        )}
      </div>

      <div className="flex min-w-0 flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-[17px] font-semibold">
            {!u || u.pages.length === 0
              ? "Waiting for your phone..."
              : `${u.pages.length} ${u.pages.length === 1 ? "page" : "pages"} received`}
          </h3>
          {u && !reading && u.pages.length > 0 && (
            <span className="text-[13px] text-foreground/55">
              Is a page missing? Take it now, before you leave the ward.
            </span>
          )}
        </div>
        {error && (
          <p
            role="alert"
            className="rounded-xl bg-red-50 p-3 text-[14px] text-red-800"
          >
            {error}
          </p>
        )}
        {u?.error && !reading && (
          <p
            role="alert"
            className="rounded-xl bg-amber-50 p-3 text-[14px] text-amber-900"
          >
            {u.error}
          </p>
        )}
        {u && u.pages.length > 0 ? (
          <PageThumbs
            uploadId={u.id}
            pages={u.pages}
            reading={reading}
            className="lg:grid-cols-4"
          />
        ) : (
          <div className="flex min-h-48 flex-1 items-center justify-center rounded-2xl border-2 border-dashed border-black/[0.08] text-[14px] text-foreground/45">
            Pages appear here within a few seconds of each photo.
          </div>
        )}
        <div className="mt-auto flex flex-col gap-2 sm:flex-row">
          <Button
            size="lg"
            className="h-12 rounded-full px-6"
            disabled={!u || u.pages.length === 0 || reading}
            onClick={() => void read()}
          >
            {reading ? <Loader2 className="animate-spin" /> : <ScanText />}
            {reading ? "Reading page by page..." : "Read the pages"}
          </Button>
          <Button
            variant="outline"
            size="lg"
            className="h-12 rounded-full bg-white px-6"
            disabled={reading}
            onClick={() => void restart()}
          >
            <RotateCcw /> Start over
          </Button>
        </div>
      </div>
    </section>
  );
}
