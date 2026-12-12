import { ApiError, api, type Schemas, unwrap } from "@/shared/api/client";

export type Upload = Schemas["UploadOut"];
export type Page = Schemas["PageOut"];
export type CaseRecordOut = Schemas["CaseRecordOut"];

/** An upload stops changing once it is read, approved or discarded: stop polling then. */
export const isSettled = (u: Upload | undefined) =>
  Boolean(u && ["ready", "failed", "approved", "discarded"].includes(u.status));

export const createUpload = () => unwrap(api.POST("/api/v1/uploads"));

export const getUpload = (id: string) =>
  unwrap(
    api.GET("/api/v1/uploads/{upload_id}", {
      params: { path: { upload_id: id } },
    }),
  );

export const deletePage = (id: string, n: number) =>
  unwrap(
    api.DELETE("/api/v1/uploads/{upload_id}/pages/{n}", {
      params: { path: { upload_id: id, n } },
    }),
  );

export const reorderPages = (id: string, order: number[]) =>
  unwrap(
    api.PUT("/api/v1/uploads/{upload_id}/pages/order", {
      params: { path: { upload_id: id } },
      body: { order },
    }),
  );

export const readPages = (id: string) =>
  unwrap(
    api.POST("/api/v1/uploads/{upload_id}/read", {
      params: { path: { upload_id: id } },
    }),
  );

export const deletePhotos = (id: string) =>
  unwrap(
    api.DELETE("/api/v1/uploads/{upload_id}/pages", {
      params: { path: { upload_id: id } },
    }),
  );

export async function discardUpload(id: string): Promise<void> {
  const res = await globalThis.fetch(
    new URL(`/api/v1/uploads/${id}`, window.location.origin).toString(),
    {
      method: "DELETE",
      credentials: "same-origin",
    },
  );
  if (!res.ok && res.status !== 204) throw await failure(res);
}

/** The page's photo (staff only, never cached). The page id refreshes it after a retake. */
export const pageUrl = (uploadId: string, page: Pick<Page, "n" | "id">) =>
  `/api/v1/uploads/${uploadId}/pages/${page.n}?v=${page.id}`;

async function failure(res: Response): Promise<ApiError> {
  const data = (await res.json().catch(() => ({}))) as {
    error?: { code?: string; message?: string; details?: unknown };
  };
  return new ApiError(
    res.status,
    data.error?.message ?? `Request failed (${res.status})`,
    data.error?.code,
    data.error?.details,
  );
}

/** One page as the raw body: a photo (already shrunk) or a PDF. */
export async function addPage(
  id: string,
  body: Blob,
  contentType: string,
): Promise<{ n: number }> {
  const res = await globalThis.fetch(
    new URL(`/api/v1/uploads/${id}/pages`, window.location.origin).toString(),
    {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": contentType },
      body,
    },
  );
  if (!res.ok) throw await failure(res);
  return (await res.json()) as { n: number };
}

export const getRecord = (id: string) =>
  unwrap(
    api.GET("/api/v1/case-records/{record_id}", {
      params: { path: { record_id: id } },
    }),
  );
