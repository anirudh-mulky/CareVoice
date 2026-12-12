import type { RouteObject } from "react-router-dom";
import { page } from "@/shared/lazyRoute";

/** Mounted under /doctor, so a phone that must sign in first comes back here (?next=/doctor/...). */
export const captureRoutes: RouteObject[] = [
  {
    path: "capture/new",
    lazy: page(
      () => import("./CapturePage"),
      (m) => m.NewCapturePage,
    ),
  },
  {
    path: "capture/:uploadId",
    lazy: page(
      () => import("./CapturePage"),
      (m) => m.CapturePage,
    ),
  },
  {
    path: "case-records/:recordId",
    lazy: page(
      () => import("./CaseRecordPage"),
      (m) => m.CaseRecordPage,
    ),
  },
];
