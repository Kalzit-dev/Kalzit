import type { QueryClient } from "@tanstack/react-query";
import {
  createRoute,
  createRouter,
  lazyRouteComponent,
  type RouterHistory,
} from "@tanstack/react-router";
import { adminRoutes } from "../features/admin/routes";
import { askRoutes } from "../features/ai/chat/routes";
import { alertingRoutes } from "../features/alerting/routes";
import { dashboardsRoutes } from "../features/dashboards/routes";
import { sourceStatusQuery } from "../features/datasources/api";
import { datasourcesRoutes } from "../features/datasources/routes";
import { exploreRoutes } from "../features/explore/routes";
import { appsRoutes } from "../features/plugins/apps/routes";
import { reportsRoutes } from "../features/reports/routes";
import { settingsRoutes } from "../features/settings/routes";
import { startQuery } from "../features/start/api";
import { handbookRoutes } from "../handbook/routes";
import { basePath } from "../lib/basePath";
import { switchOn } from "../lib/switches";
import { forgetClippingAncestors } from "../lib/tooltipPlace";
import { HomePage } from "../pages/HomePage";
import { PendingPage } from "../pages/StatusPages";
import { redirectToStartDashboard } from "../preferences/startDashboard";
import { recentsQuery, starsQuery } from "../shell/homeApi";
import {
  activityQuery,
  dashboardCountQuery,
  datasourceCountQuery,
  memberCountQuery,
  recentChangesQuery,
} from "../shell/startData";
import {
  anmeldenRoute,
  appRoute,
  confirmEmailRoute,
  helpRoute,
  inviteRoute,
  localLoginRoute,
  loginRoute,
  ownPageRoute,
  ownPagesRoute,
  publicDashboardRoute,
  publicExplorationRoute,
  publicExplorationSnapshotRoute,
  publicOtherRoute,
  publicSnapshotRoute,
  registerRoute,
  resetPasswordRoute,
  rootRoute,
  setupRoute,
  ssoTestRoute,
} from "./baseRoutes";
import { grafanaAddressRoutes } from "./grafanaAddresses";
import { primeOnNavigation } from "./primePage";

export { type LoginSearch, parseLoginSearch, type RouterContext } from "./baseRoutes";

/** The Start page made of blocks (board Start089), loaded only where its switch is on. */
const BlocksPage = lazyRouteComponent(() => import("../features/start/StartPage"), "StartPage");

/** `preload` is what the router waits for before it draws the page. */
const Home = Object.assign(() => (switchOn("start_blocks") ? <BlocksPage /> : <HomePage />), {
  preload: async () => {
    if (switchOn("start_blocks")) {
      await BlocksPage.preload?.();
    }
  },
});

const homeRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/",
  beforeLoad: ({ context, preload }) =>
    redirectToStartDashboard(context.queryClient, context.me, preload),
  staticData: {
    prime: (ask, { orgId, permissions, team }) => {
      if (switchOn("start_blocks")) {
        ask(startQuery(orgId));
        // What the blocks of nearly every view show, without waiting for the view.
        if (team !== undefined) {
          ask(starsQuery(orgId, team ?? undefined));
          ask(recentsQuery(orgId, team ?? undefined));
        }
        return;
      }
      ask(dashboardCountQuery(orgId));
      ask(datasourceCountQuery(orgId));
      ask(sourceStatusQuery(orgId));
      if (permissions.has("users:read")) ask(memberCountQuery(orgId));
      if (permissions.has("audit:read")) {
        ask(activityQuery(orgId));
        ask(recentChangesQuery(orgId));
      }
    },
  },
  component: Home,
});

const routeTree = rootRoute.addChildren([
  setupRoute,
  loginRoute,
  anmeldenRoute,
  localLoginRoute,
  ssoTestRoute,
  helpRoute,
  inviteRoute,
  resetPasswordRoute,
  confirmEmailRoute,
  registerRoute,
  ownPageRoute,
  ownPagesRoute,
  publicDashboardRoute,
  publicSnapshotRoute,
  publicExplorationRoute,
  publicExplorationSnapshotRoute,
  publicOtherRoute,
  appRoute.addChildren([
    homeRoute,
    ...dashboardsRoutes,
    ...exploreRoutes,
    ...askRoutes,
    ...alertingRoutes,
    ...reportsRoutes,
    ...datasourcesRoutes,
    ...adminRoutes,
    ...settingsRoutes,
    ...appsRoutes,
    ...grafanaAddressRoutes,
    ...handbookRoutes,
  ]),
]);
export function createAppRouter(queryClient: QueryClient, history?: RouterHistory) {
  const router = createRouter({
    routeTree,
    // Behind a reverse proxy under a sub-path (`server.base_path`), every route lives below it.
    basepath: basePath() || "/",
    context: { queryClient },
    ...(history === undefined ? {} : { history }),
    defaultPreload: "intent",
    // The query cache owns freshness; the router should not keep its own stale copies.
    defaultPreloadStaleTime: 0,
    defaultPendingComponent: PendingPage,
    scrollRestoration: true,
    // Next to the sidebar the page scrolls in the main area, not the window: a new page starts
    // at its top there too, and Back restores where it was (AppShell names it for that).
    scrollToTopSelectors: ["#main"],
  });
  // Another page may put the same charts into other scroll boxes: tooltips look up again what
  // clips them (lib/tooltipPlace.ts caches it between pointer moves).
  router.subscribe("onResolved", forgetClippingAncestors);
  primeOnNavigation(router, queryClient);
  return router;
}

export type AppRouter = ReturnType<typeof createAppRouter>;

declare module "@tanstack/react-router" {
  interface Register {
    router: AppRouter;
  }
}
