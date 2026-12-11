import type { ReactNode } from "react";
import type { RouteObject } from "react-router-dom";
import { RolePickerPage } from "./RolePickerPage";

/** The product page has its own full-width shell; `actions` sit in its header (walkthrough, reset). */
export function rolePickerRoutes(actions?: ReactNode): RouteObject[] {
  return [{ path: "/", element: <RolePickerPage actions={actions} /> }];
}
