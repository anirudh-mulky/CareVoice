import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  Camera,
  ChevronLeft,
  FileUp,
  Loader2,
  RotateCcw,
  ScanText,
  Trash2,
  X,
} from "lucide-react";
import { type ChangeEvent, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { shrinkImage } from "@/features/discharge/api";
import { Button } from "@/shared/ui/button";
import {
  addPage,
  createUpload,
  deletePage,
  discardUpload,
  getUpload,
  isSettled,
  readPages,
  reorderPages,
  type Upload,
} from "./api";
import { PageThumbs } from "./PageThumbs";

const key = (id: string) => ["upload", id] as const;

/** /doctor/capture/new: start an upload on the phone, then open it. */
export function NewCapturePage() {
  const navigate = useNavigate();
  const started = useRef(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    createUpload()
      .then((u) => navigate(`/doctor/capture/${u.id}`, { replace: true }))
      .catch((err: unknown) =>
        setError(err instanceof Error ? err.message : "Could not start."),
      );
  }, [navigate]);
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
      {error ? (
        <p className="text-[15px] text-red-700">{error}</p>
      ) : (
        <Loader2
          className="size-8 animate-spin text-foreground/50"
          aria-label="Starting"
        />
      )}
    </div>
  );
}

/** The doctor's phone: photograph each page; each one uploads at once. */
export function CapturePage() {
  const { uploadId = "" } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const upload = useQuery({
    queryKey: key(uploadId),
    queryFn: () => getUpload(uploadId),
    refetchInterval: (q) => (isSettled(q.state.data) ? false : 3000),
  });
  const [sending, setSending] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const retakeOf = useRef<number | null>(null);
  const camera = useRef<HTMLInputElement>(null);

  const refresh = (next?: Upload) => {
    if (next) queryClient.setQueryData(key(uploadId), next);
    void queryClient.invalidateQueries({ queryKey: key(uploadId) });
  };

  const run = async (work: () => Promise<Upload | void>) => {
    setError(null);
    try {
      refresh((await work()) ?? undefined);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "That did not work. Try again.",
      );
      refresh();
    }
  };

  const send = async (file: File) => {
    const isPdf = file.type === "application/pdf";
    if (!isPdf && !file.type.startsWith("image/"))
      throw new Error("Choose a photo or a PDF.");
    // Always re-encode photos: this drops the EXIF data, including the GPS location.
    const body = isPdf ? file : await shrinkImage(file, 2000, { force: true });
    return addPage(
      uploadId,
      body,
      isPdf ? file.type : body.type || "image/jpeg",
    );
  };

  const onFiles = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = ""; // the same file can be chosen again
    const retake = retakeOf.current;
    retakeOf.current = null;
    if (!files.length) return;
    setSending((n) => n + files.length);
    setError(null);
    try {
      if (retake !== null) {
        // Retake = delete the old page, add the new one, and put it back in its place.
        await deletePage(uploadId, retake);
        const { n } = await send(files[0]!);
        const order = Array.from({ length: n }, (_, i) => i + 1).filter(
          (x) => x !== n,
        );
        order.splice(retake - 1, 0, n);
        refresh(await reorderPages(uploadId, order));
      } else {
        for (const file of files) {
          await send(file);
          refresh();
        }
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "The page did not upload. Try again.",
      );
      refresh();
    } finally {
      setSending((n) => Math.max(0, n - files.length));
    }
  };

  const u = upload.data;
  if (upload.isError) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-4 p-8 text-center">
        <p className="text-[16px]">
          This upload was not found. It may belong to another hospital, or it
          was cancelled.
        </p>
        <Button asChild className="h-12 rounded-full px-6">
          <Link to="/doctor/capture/new">Start a new capture</Link>
        </Button>
      </div>
    );
  }
  if (!u) {
    return (
      <div className="flex flex-1 items-center justify-center p-8">
        <Loader2
          className="size-8 animate-spin text-foreground/50"
          aria-label="Loading"
        />
      </div>
    );
  }

  const reading = u.status === "reading";
  const closed = u.status === "approved" || u.status === "discarded";
  const canEdit = !reading && !closed && sending === 0;
  const full = u.pages.length >= u.max_pages;

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-5 pb-32">
      <header className="flex flex-col gap-1">
        <Link
          to="/doctor"
          className="inline-flex w-fit items-center gap-1.5 text-[13.5px] font-medium text-foreground/55"
        >
          <ArrowLeft className="size-4" aria-hidden /> Patients
        </Link>
        <h1 className="font-display text-[32px] leading-[1.1] font-medium tracking-[-0.02em]">
          Photograph the pages
        </h1>
        <p className="text-[15px] text-foreground/65">
          Case sheet and discharge summary, one page at a time, flat and in good
          light. Each page goes straight to the hospital's server.
        </p>
      </header>

      {u.status === "discarded" && (
        <p role="status" className="rounded-2xl bg-white p-4 text-[15px]">
          This capture was cancelled and its photos were deleted.
        </p>
      )}
      {u.status === "approved" && (
        <p
          role="status"
          className="rounded-2xl bg-emerald-50 p-4 text-[15px] text-emerald-900"
        >
          This record was approved and became a care card.
        </p>
      )}

      {!closed && (
        <div className="flex flex-col gap-2">
          <input
            ref={camera}
            type="file"
            accept="image/*"
            capture="environment"
            className="sr-only"
            aria-label="Take a photo of a page"
            onChange={(e) => void onFiles(e)}
          />
          <Button
            size="lg"
            className="h-16 rounded-2xl text-[18px]"
            disabled={!canEdit || full}
            onClick={() => {
              retakeOf.current = null;
              camera.current?.click();
            }}
          >
            {sending ? (
              <Loader2 className="size-6 animate-spin" />
            ) : (
              <Camera className="size-6" />
            )}
            {sending
              ? "Uploading..."
              : u.pages.length
                ? "Add the next page"
                : "Add page"}
          </Button>
          <label className="inline-flex h-11 cursor-pointer items-center justify-center gap-2 rounded-2xl bg-white text-[14.5px] font-medium ring-1 ring-black/[0.08] has-[:disabled]:opacity-50">
            <FileUp className="size-4" aria-hidden /> Add a PDF from the
            hospital system
            <input
              type="file"
              accept="application/pdf"
              className="sr-only"
              disabled={!canEdit || full}
              onChange={(e) => void onFiles(e)}
            />
          </label>
          <p className="text-center text-[13px] text-foreground/55 tabular-nums">
            {u.pages.length} of {u.max_pages} pages
          </p>
        </div>
      )}

      {error && (
        <p
          role="alert"
          className="rounded-2xl bg-red-50 p-3 text-[14.5px] text-red-800"
        >
          {error}
        </p>
      )}
      {u.error && !reading && (
        <p
          role="alert"
          className="rounded-2xl bg-amber-50 p-3 text-[14.5px] text-amber-900"
        >
          {u.error}
        </p>
      )}

      {u.pages.length > 0 && (
        <PageThumbs
          uploadId={uploadId}
          pages={u.pages}
          reading={reading}
          actions={
            canEdit
              ? (page) => (
                  <>
                    <Button
                      variant="ghost"
                      className="h-11 flex-1 rounded-xl px-1 text-[13px]"
                      onClick={() => {
                        retakeOf.current = page.n;
                        camera.current?.click();
                      }}
                    >
                      <RotateCcw className="size-4" /> Retake
                    </Button>
                    {page.n > 1 && (
                      <Button
                        variant="ghost"
                        className="h-11 rounded-xl px-2"
                        aria-label={`Move page ${page.n} earlier`}
                        onClick={() => {
                          const order = u.pages.map((p) => p.n);
                          order.splice(page.n - 2, 2, page.n, page.n - 1);
                          void run(() => reorderPages(uploadId, order));
                        }}
                      >
                        <ChevronLeft className="size-4" />
                      </Button>
                    )}
                    <Button
                      variant="ghost"
                      className="h-11 rounded-xl px-2 text-red-700"
                      aria-label={`Delete page ${page.n}`}
                      onClick={() =>
                        void run(() => deletePage(uploadId, page.n))
                      }
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  </>
                )
              : undefined
          }
        />
      )}

      {!closed && (
        <div className="fixed inset-x-0 bottom-0 z-20 border-t border-black/[0.06] bg-white/95 p-3 backdrop-blur lg:static lg:mt-2 lg:rounded-2xl lg:border-0 lg:bg-transparent lg:p-0">
          <div className="mx-auto flex max-w-2xl flex-col gap-2">
            {u.status === "ready" && u.record_id ? (
              <Button
                size="lg"
                className="h-14 rounded-2xl text-[17px]"
                onClick={() => navigate(`/doctor/case-records/${u.record_id}`)}
              >
                <ScanText className="size-5" /> Open the case record
              </Button>
            ) : (
              <Button
                size="lg"
                className="h-14 rounded-2xl text-[17px]"
                disabled={!canEdit || u.pages.length === 0}
                onClick={() => void run(() => readPages(uploadId))}
              >
                {reading ? (
                  <Loader2 className="size-5 animate-spin" />
                ) : (
                  <ScanText className="size-5" />
                )}
                {reading ? "Reading page by page..." : "Read the pages"}
              </Button>
            )}
            {u.status === "ready" && (
              <Button
                variant="outline"
                className="h-11 rounded-2xl bg-white"
                disabled={!canEdit}
                onClick={() => void run(() => readPages(uploadId))}
              >
                Read again (replaces the record)
              </Button>
            )}
            <Button
              variant="ghost"
              className="h-10 rounded-2xl text-[13.5px] text-foreground/60"
              disabled={reading}
              onClick={() => {
                if (
                  !window.confirm(
                    "Cancel this capture? Its photos are deleted at once.",
                  )
                )
                  return;
                void run(async () => {
                  await discardUpload(uploadId);
                });
              }}
            >
              <X className="size-4" /> Cancel and delete the photos
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
