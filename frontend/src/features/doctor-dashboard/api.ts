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
