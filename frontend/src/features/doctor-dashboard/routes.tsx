import type { RouteObject } from "react-router-dom";
import { captureRoutes } from "@/features/capture/routes";
import { dischargeRoutes } from "@/features/discharge/routes";
import { patientRecordRoutes } from "@/features/patient-record/routes";
import { reportDoctorRoutes } from "@/features/reports/routes";
import { staffRoutes } from "@/features/staff/routes";
import { templateRoutes } from "@/features/templates/routes";
import { page } from "@/shared/lazyRoute";
import { RouteError } from "@/shared/RouteError";
import { RouteLoading } from "@/shared/RouteLoading";

export const doctorRoutes: RouteObject[] = [
  {
    path: "/doctor",
    lazy: page(
      () => import("./DoctorLayout"),
      (m) => m.DoctorLayout,
    ),
    hydrateFallbackElement: <RouteLoading />,
    errorElement: <RouteError />,
    children: [
      {
        index: true,
        lazy: page(
          () => import("./DoctorHomePage"),
          (m) => m.DoctorHomePage,
        ),
      },
      ...dischargeRoutes,
      ...captureRoutes,
      ...templateRoutes,
      ...reportDoctorRoutes,
      ...patientRecordRoutes,
      ...staffRoutes,
    ],
  },
];
