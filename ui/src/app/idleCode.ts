import type { QueryClient } from "@tanstack/react-query";
import { meQuery } from "../api/auth";
import { orgQuery } from "../api/orgs";
import { currentOrgOf, type OrgPermissions, orgPermissionsOf } from "../org/useOrg";
import type { AppRouter } from "./router";

/**
 * The code of the main areas, loaded once the first page stands and the browser has nothing else
 * to do, one area after the other: a first visit then waits for its data alone, also on a phone,
 * which has no pointer to announce a tap. Code only, no data; and none that the person's rights
 * give no way to. The files are cached for good, so a later page load has them too.
 */

/** Not before the page had this long to finish. */
export const QUIET_MS = 2_000;

/** The longest one area waits for an idle moment. */
const IDLE_LIMIT_MS = 5_000;

type Rights = Pick<OrgPermissions, "has" | "isServerAdmin">;

/** One address per area, the likeliest first (ids stand for any). */
const AREAS: readonly { path: string; for?: (rights: Rights) => boolean }[] = [
  { path: "/dashboards" },
  { path: "/dashboards/any" },
  { path: "/explore", for: (rights) => rights.has("datasources:query") },
  { path: "/alerting", for: (rights) => rights.has("alerts:read") },
  { path: "/reports", for: (rights) => rights.has("reports:read") },
  { path: "/data-sources", for: (rights) => rights.has("datasources:read") },
  { path: "/account/profile" },
  {
    path: "/admin/org/members",
    for: (rights) => rights.isServerAdmin || rights.has("users:write"),
  },
];

/** Whether the browser was told to save data. */
function savesData(): boolean {
  return (
    (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData === true
  );
}

function idle(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof requestIdleCallback === "function") {
      requestIdleCallback(() => resolve(), { timeout: IDLE_LIMIT_MS });
    } else {
      setTimeout(resolve, 200);
    }
  });
}

/** Loads the areas' code for the person signed in now; false when nobody is, yet. */
async function loadAreas(router: AppRouter, queryClient: QueryClient): Promise<boolean> {
  for (const area of AREAS) {
    await idle();
    const me = queryClient.getQueryData(meQuery.queryKey);
    const org = me === undefined || me === null ? undefined : currentOrgOf(me);
    const details =
      org === undefined ? undefined : queryClient.getQueryData(orgQuery(org.id).queryKey);
    if (me === undefined || me === null || details === undefined) {
      return false;
    }
    if (area.for?.(orgPermissionsOf(details.permissions, me.isServerAdmin, true)) === false) {
      continue;
    }
    const [routes] = router.getMatchedRoutes(area.path);
    try {
      await Promise.all(routes.map((route) => router.loadRouteChunk(route)));
    } catch {
      // Offline, or a server that was updated: the page itself says so when someone opens it.
      return true;
    }
  }
  return true;
}

/** Starts it after the first page of a signed-in person, once per page load. */
export function loadCodeWhenIdle(router: AppRouter, queryClient: QueryClient): void {
  if (savesData()) {
    return;
  }
  let running = false;
  const stop = router.subscribe("onResolved", () => {
    if (running || !queryClient.getQueryData(meQuery.queryKey)) {
      return;
    }
    running = true;
    setTimeout(() => {
      void loadAreas(router, queryClient).then((done) => {
        running = false;
        if (done) stop();
      });
    }, QUIET_MS);
  });
}
