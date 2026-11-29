import type { RouteObject } from "react-router-dom";
import { page } from "@/shared/lazyRoute";
import { RouteError } from "@/shared/RouteError";
import { RouteLoading } from "@/shared/RouteLoading";

/** Mock sign-in and sign-up, full screen (outside the staff shell). */
export const authRoutes: RouteObject[] = [
  {
    path: "/login",
    lazy: page(() => import("./LoginPage"), (m) => m.LoginPage),
    hydrateFallbackElement: <RouteLoading />,
    errorElement: <RouteError />,
  },
  {
    path: "/signup",
    lazy: page(() => import("./SignupPage"), (m) => m.SignupPage),
    hydrateFallbackElement: <RouteLoading />,
    errorElement: <RouteError />,
  },
];
