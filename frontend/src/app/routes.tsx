import { Outlet, type RouteObject } from "react-router-dom";
import { authRoutes } from "@/features/auth/routes";
import { ResetDemoButton } from "@/features/demo/ResetDemoButton";
import { walkthroughRoutes } from "@/features/how-it-works/routes";
import { WalkthroughLink } from "@/features/how-it-works/WalkthroughLink";
import { devVoiceRoutes } from "@/features/dev-voice/routes";
import { doctorRoutes } from "@/features/doctor-dashboard/routes";
import { patientLinkRoutes, patientPickerRoutes } from "@/features/patient-home/routes";
import { rolePickerRoutes } from "@/features/role-picker/routes";
import { Layout } from "@/shared/Layout";
import { RouteError } from "@/shared/RouteError";
import { RouteLoading } from "@/shared/RouteLoading";
import { NotBuiltYetPage } from "@/shared/NotBuiltYetPage";

/** Each feature exports its routes. The main screen loads at once; other screens load on demand. */
const featureRoutes: RouteObject[] = [...rolePickerRoutes, ...patientPickerRoutes, ...walkthroughRoutes, ...devVoiceRoutes];

export const routes: RouteObject[] = [
  // The patient link and the doctor app have their own full-screen shells.
  ...patientLinkRoutes,
  ...doctorRoutes,
  ...authRoutes,
  {
    path: "/",
    element: (
      <Layout
        actions={
          <>
            <WalkthroughLink />
            <ResetDemoButton />
          </>
        }
      >
        <Outlet />
      </Layout>
    ),
    hydrateFallbackElement: <RouteLoading />,
    errorElement: <RouteError />,
    children: [...featureRoutes, { path: "*", element: <NotBuiltYetPage /> }],
  },
];
