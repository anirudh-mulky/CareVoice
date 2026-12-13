import {
  ApiError,
  api,
  type DischargeCard,
  type ExtractResponse,
  unwrap,
} from "@/shared/api/client";

export const extractDischarge = (transcript: string) =>
  unwrap(api.POST("/api/v1/discharges/extract", { body: { transcript } }));

export const dischargeTemplates = () =>
  unwrap(api.GET("/api/v1/discharges/templates"));

export const createDraft = (card: DischargeCard) =>
  unwrap(api.POST("/api/v1/discharges", { body: card }));

export const getDischarge = (id: string) =>
  unwrap(
    api.GET("/api/v1/discharges/{discharge_id}", {
      params: { path: { discharge_id: id } },
    }),
  );

export const updateDraft = (id: string, card: DischargeCard) =>
  unwrap(
    api.PATCH("/api/v1/discharges/{discharge_id}", {
      params: { path: { discharge_id: id } },
      body: card,
    }),
  );

export type Consent = {
  consent_by: "patient" | "carer";
  consent_method: "spoken" | "ticked";
};

/** Consent is sent the first time; a patient who already agreed needs none. */
export const approveDischarge = (
  id: string,
  idempotencyKey: string,
  consent: Consent | null,
) =>
  unwrap(
    api.POST("/api/v1/discharges/{discharge_id}/approve", {
      params: {
        path: { discharge_id: id },
        header: { "Idempotency-Key": idempotencyKey },
      },
      body: consent ?? {},
    }),
  );

/** Fresh patient and carer links for an approved discharge. */
export const shareLinks = (id: string) =>
  unwrap(
    api.POST("/api/v1/delivery/discharges/{discharge_id}/links", {
      params: { path: { discharge_id: id } },
    }),
  );

/** What the patient will see and hear, in their language, before approval (nothing is sent). */
export const previewCard = (id: string) =>
  unwrap(
    api.GET("/api/v1/delivery/discharges/{discharge_id}/preview", {
      params: { path: { discharge_id: id } },
    }),
  );

/** The signed discharge summary (photo, PDF or text) -> a draft card. Nothing is saved. */
export async function extractSummary(
  body: Blob | string,
  contentType: string,
): Promise<ExtractResponse> {
  const url = new URL(
    "/api/v1/discharges/summary",
    window.location.origin,
  ).toString();
  const res = await globalThis.fetch(url, {
    method: "POST",
    credentials: "same-origin",
    headers: { "content-type": contentType },
    body,
  });
  const data = (await res.json().catch(() => ({}))) as ExtractResponse & {
    error?: { code?: string; message?: string; details?: unknown };
  };
  if (!res.ok) {
    throw new ApiError(
      res.status,
      data.error?.message ?? `Request failed (${res.status})`,
      data.error?.code,
      data.error?.details,
    );
  }
  return data;
}

type PageType = "image/jpeg" | "image/png" | "image/webp" | "application/pdf";
const PAGE_TYPES: PageType[] = ["image/jpeg", "image/png", "image/webp", "application/pdf"];

async function toBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

/** Every page of the summary, in order -> one draft card. Sent only once all pages are taken. */
export async function extractSummaryPages(pages: Blob[]): Promise<ExtractResponse> {
  const body = {
    pages: await Promise.all(
      pages.map(async (page) => ({
        content_type: PAGE_TYPES.find((t) => t === page.type) ?? "image/jpeg",
        data: await toBase64(page),
      })),
    ),
  };
  return unwrap(api.POST("/api/v1/discharges/summary/pages", { body }));
}

/** Keep the photographed pages with the draft; the patient sees them once it is approved. */
export async function saveSummaryPages(dischargeId: string, pages: Blob[]): Promise<void> {
  const body = {
    pages: await Promise.all(
      pages.map(async (page) => ({
        content_type: PAGE_TYPES.find((t) => t === page.type) ?? "image/jpeg",
        data: await toBase64(page),
      })),
    ),
  };
  const { response } = await api.PUT("/api/v1/records/discharges/{discharge_id}/summary-pages", {
    params: { path: { discharge_id: dischargeId } },
    body,
  });
  if (!response.ok) throw new Error(`Could not save the summary photos (${response.status})`);
}

/** A synthetic printed summary to try the flow with (or print and photograph). */
export async function sampleSummary(): Promise<string> {
  const res = await globalThis.fetch(
    new URL(
      "/api/v1/discharges/summary/sample",
      window.location.origin,
    ).toString(),
    {
      credentials: "same-origin",
    },
  );
  if (!res.ok)
    throw new ApiError(res.status, "Could not load the sample summary.");
  return res.text();
}

/** The recovery brief for the follow-up visit (English, from the record). */
export const recoveryBrief = (id: string) =>
  unwrap(
    api.GET("/api/v1/discharges/{discharge_id}/brief", {
      params: { path: { discharge_id: id } },
    }),
  );

/** Phone photos are large: send at most ~2000 px, as JPEG. Falls back to the original file.
 * force: always re-encode, so the photo's EXIF (including GPS location) never leaves the phone. */
export async function shrinkImage(
  file: File,
  maxSide = 2000,
  { force = false }: { force?: boolean } = {},
): Promise<Blob> {
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    if (!force && scale === 1 && file.size < 2_500_000) return file;
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas
      .getContext("2d")
      ?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", 0.88),
    );
    return blob ?? file;
  } catch {
    return file;
  }
}
