import type { RouteObject } from "react-router-dom";
import { page } from "@/shared/lazyRoute";

/** The scrolling walkthrough, opened from "Walkthrough" in the header. */
export const walkthroughRoutes: RouteObject[] = [
  { path: "how-it-works", lazy: page(() => import("./WalkthroughPage"), (m) => m.WalkthroughPage) },
];
