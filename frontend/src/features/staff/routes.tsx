import type { RouteObject } from "react-router-dom";
import { page } from "@/shared/lazyRoute";

/** Mounted under /doctor by the doctor-dashboard routes. */
export const staffRoutes: RouteObject[] = [
  {
    path: "me",
    lazy: page(
      () => import("./ProfilePage"),
      (m) => m.ProfilePage,
    ),
  },
  {
    path: "staff",
    lazy: page(
      () => import("./StaffPage"),
      (m) => m.StaffPage,
    ),
  },
];
