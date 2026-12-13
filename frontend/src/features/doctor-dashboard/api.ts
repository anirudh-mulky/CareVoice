import type { StaffView } from "@/shared/auth";
import { api, unwrap, type DischargeListItem } from "@/shared/api/client";

export type DischargeFilter = DischargeListItem["status"] | "all";

export const listDischarges = (
  status: DischargeFilter = "all",
  q = "",
  view?: StaffView,
) =>
  unwrap(
    api.GET("/api/v1/discharges", {
      params: {
        query: {
          ...(status !== "all" ? { status } : {}),
          ...(q.trim() ? { q: q.trim() } : {}),
          ...(view ? { view } : {}),
        },
      },
    }),
  );

/** Close a care episode: reminders stop and the patient's links stop working. */
export const closeEpisode = (dischargeId: string) =>
  unwrap(
    api.POST("/api/v1/discharges/{discharge_id}/close", {
      params: { path: { discharge_id: dischargeId } },
    }),
  );

/** Care days over: take the patient off the list and off their own pages. Nothing is deleted. */
export const removePatient = (dischargeId: string) =>
  unwrap(
    api.POST("/api/v1/discharges/{discharge_id}/remove", {
      params: { path: { discharge_id: dischargeId } },
    }),
  );

/** Delete a draft that was never sent. Kept in the database; gone from every list. */
export const discardDraft = async (dischargeId: string) => {
  const { error, response } = await api.DELETE("/api/v1/discharges/{discharge_id}", {
    params: { path: { discharge_id: dischargeId } },
  });
  if (!response.ok) {
    const body = (error ?? {}) as { error?: { message?: string } };
    throw new Error(body.error?.message ?? `Could not delete the draft (${response.status})`);
  }
};
