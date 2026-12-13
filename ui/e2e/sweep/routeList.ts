import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { type AppRoute, matchesRoute, routeParams } from "../support/routes";

/**
 * The crawler's route list (docs/quality/sweep-088/plan.md, 2.1 "Routes"), generated from the
 * router: every route of `support/routes.ts` becomes one address, or one per settings section,
 * with its parameters filled from the seeded records. Nobody lists pages by hand; a new route is
 * crawled the day it is added, and one whose parameter has no value here fails
 * `routeList.test.ts` until it gets one.
 */

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "src");

/** The seeded records a crawl fills route parameters with (`seedExtras`, the world, the owner). */
export interface CrawlIds {
  orgId: string;
  userId: string;
  dashboardId: string;
  /** The world's dashboard has one panel, `p1`. */
  panelId: string;
  snapshotId: string;
  analysisId: string;
  playlistId: string;
  reportId: string;
  ruleId: string;
  policyId: string;
  sourceId: string;
  roleId: string;
  teamId: string;
  publicToken: string;
  snapshotToken: string;
  /** A dashboard that came from a Grafana import: only it has an import report. */
  importedDashboardId: string;
  /** An app plugin and one of its pages, answered by the sweep's route handlers. */
  appId: string;
  appPageId: string;
  pluginId: string;
}

/** Ids for checks that build the list without a server (the unit tests). */
export const PLACEHOLDER_IDS: CrawlIds = {
  orgId: "org1",
  userId: "user1",
  dashboardId: "dash1",
  panelId: "p1",
  snapshotId: "snap1",
  analysisId: "ana1",
  playlistId: "list1",
  reportId: "rep1",
  ruleId: "rule1",
  policyId: "pol1",
  sourceId: "src1",
  roleId: "role1",
  teamId: "team1",
  publicToken: "tok1",
  snapshotToken: "tok2",
  importedDashboardId: "dash2",
  appId: "dev.app",
  appPageId: "overview",
  pluginId: "dev.app",
};

/** Values of route parameters by their name. `$section` and `$token` are decided per route. */
const PARAMS: Readonly<Record<string, (ids: CrawlIds) => string>> = {
  orgId: (ids) => ids.orgId,
  userId: (ids) => ids.userId,
  dashboardId: (ids) => ids.dashboardId,
  panelId: (ids) => ids.panelId,
  snapshotId: (ids) => ids.snapshotId,
  analysisId: (ids) => ids.analysisId,
  playlistId: (ids) => ids.playlistId,
  reportId: (ids) => ids.reportId,
  ruleId: (ids) => ids.ruleId,
  policyId: (ids) => ids.policyId,
  datasourceId: (ids) => ids.sourceId,
  roleId: (ids) => ids.roleId,
  teamId: (ids) => ids.teamId,
  appId: (ids) => ids.appId,
  pageId: (ids) => ids.appPageId,
  pluginId: (ids) => ids.pluginId,
  page: () => "getting-started",
};

/**
 * Routes whose address is not their parameters filled in one by one, each with what it shows.
 * An entry for a route the router no longer has fails the list's test.
 */
export const ROUTE_ADDRESSES: Readonly<Record<string, (ids: CrawlIds) => string[]>> = {
  "/public/dashboards/$token": (ids) => [`/public/dashboards/${ids.publicToken}`],
  "/public/snapshots/$token": (ids) => [`/public/snapshots/${ids.snapshotToken}`],
  // Only a dashboard from a Grafana import has a report; any other answers 404.
  "/dashboards/$dashboardId/import-report": (ids) => [
    `/dashboards/${ids.importedDashboardId}/import-report`,
  ],
  // No exploration is shared in the seed: an unknown token shows the one neutral page.
  "/public/explorations/$token": () => ["/public/explorations/sweep-unknown"],
  "/public/exploration-snapshots/$token": () => ["/public/exploration-snapshots/sweep-unknown"],
  // Every other address under /public: the one neutral page.
  "/public/$": () => ["/public/sweep-unknown"],
};

/** Routes the crawl does not open, each with its reason. A stale entry fails the list's test. */
export const UNVISITED_ROUTES: Readonly<Record<string, string>> = {
  "/anmelden/sso-test":
    "the end of a test sign-in through an identity provider, which the e2e server has none of",
};

/** One address the crawl opens. */
export interface CrawlTarget {
  /**
   * The stable name of the address in findings: the route pattern, or the address itself where
   * one route has several (the settings sections). Never a seeded id.
   */
  key: string;
  pattern: string;
  path: string;
  /** Behind the sign-in (the app shell); else opened signed out, as a visitor sees it. */
  guarded: boolean;
  /** The feature folder the route is declared in (`admin`, `dashboards`), or `app`. */
  area: string;
  file: string;
}

/** The feature folder of a route file: `features/admin/routes.tsx` is `admin`. */
export function areaOf(file: string): string {
  const parts = file.replaceAll("\\", "/").split("/");
  return parts[0] === "features" && parts[1] !== undefined ? parts[1] : (parts[0] ?? "app");
}

/** How specific a pattern is: fewer parameters first, then more segments. */
function specificity(pattern: string): [number, number] {
  return [routeParams(pattern).length, -pattern.split("/").length];
}

function moreSpecific(a: string, b: string): boolean {
  const [pa, sa] = specificity(a);
  const [pb, sb] = specificity(b);
  return pa !== pb ? pa < pb : sa < sb;
}

/** The pattern the router gives an address to among `patterns`: the most specific match. */
export function ownerOf(path: string, patterns: readonly string[]): string | undefined {
  let best: string | undefined;
  for (const pattern of patterns) {
    if (matchesRoute(pattern, path) && (best === undefined || moreSpecific(pattern, best))) {
      best = pattern;
    }
  }
  return best;
}

/**
 * The crawl's addresses for the router's routes. `sections` are the settings sections' addresses
 * (`settingsAddresses`), which a `$section` route takes those of that match it. `problems` names
 * every route without an address; the list's test wants it empty (and `staleEntries` too).
 */
export function crawlTargets(
  routes: readonly AppRoute[],
  ids: CrawlIds,
  sections: readonly string[],
): { targets: CrawlTarget[]; problems: string[] } {
  const problems: string[] = [];
  // Layout and index routes share a pattern (`/admin`); one address each.
  const byPattern = new Map<string, AppRoute>();
  for (const route of routes) {
    if (route.redirectOnly) continue;
    const known = byPattern.get(route.pattern);
    byPattern.set(route.pattern, {
      ...route,
      guarded: route.guarded || (known?.guarded ?? false),
      file: known?.file ?? route.file,
    });
  }
  const patterns = [...byPattern.keys()];
  const targets: CrawlTarget[] = [];
  for (const [pattern, route] of byPattern) {
    if (UNVISITED_ROUTES[pattern] !== undefined) continue;
    const params = routeParams(pattern);
    let paths: string[];
    const given = ROUTE_ADDRESSES[pattern];
    if (given !== undefined) {
      paths = given(ids);
    } else if (params.includes("section")) {
      paths = sections.filter((path) => matchesRoute(pattern, path));
    } else if (pattern.endsWith("/$")) {
      // A catch-all opens at its own start (`/settings/$` at `/settings`, #618).
      paths = [pattern.slice(0, -2)];
    } else {
      const missing = params.filter((name) => PARAMS[name] === undefined);
      if (missing.length > 0) {
        problems.push(
          `${pattern} (${route.file}): no value for ${missing.map((name) => `$${name}`).join(", ")}; add it to PARAMS or ROUTE_ADDRESSES in e2e/sweep/routeList.ts`,
        );
        continue;
      }
      paths = [
        pattern
          .split("/")
          .map((part) =>
            part.startsWith("$") ? encodeURIComponent(PARAMS[part.slice(1)]?.(ids) ?? "") : part,
          )
          .join("/"),
      ];
    }
    // An address a more specific route owns is that route's (`/admin/server/updates` beside
    // `/admin/server/$section`).
    const own = paths.filter(
      (path) =>
        (ownerOf(path, patterns) ?? (pattern === `${path}/$` ? pattern : undefined)) === pattern,
    );
    if (own.length === 0) {
      problems.push(
        `${pattern} (${route.file}): none of its addresses reaches it (${paths.join(", ") || "none"})`,
      );
      continue;
    }
    for (const path of own) {
      targets.push({
        key: own.length > 1 || params.includes("section") ? path : pattern,
        pattern,
        path,
        guarded: route.guarded,
        area: areaOf(route.file),
        file: route.file,
      });
    }
  }
  targets.sort((a, b) => a.key.localeCompare(b.key));
  return { targets, problems };
}

/** Hand-written entries above for routes the router no longer has: each has to go. */
export function staleEntries(routes: readonly AppRoute[]): string[] {
  const patterns = new Set(routes.map((route) => route.pattern));
  return [...Object.keys(UNVISITED_ROUTES), ...Object.keys(ROUTE_ADDRESSES)]
    .filter((pattern) => !patterns.has(pattern))
    .map(
      (pattern) => `${pattern}: listed in e2e/sweep/routeList.ts, but the router has no such route`,
    );
}

/** The table of earlier addresses of #618 (`src/features/settings/legacy.ts`), when it exists. */
export interface LegacyTable {
  SETTINGS_ADDRESSES: Readonly<Record<string, string>>;
  legacyAddress: (pathname: string) => string | undefined;
}

export const LEGACY_FILE = join(SRC, "features", "settings", "legacy.ts");

/**
 * Loads the redirect table of the earlier settings addresses, or null before it exists. The hook
 * for #618: once it is merged, its new addresses and every earlier one come from its own table.
 */
export async function loadLegacyTable(file = LEGACY_FILE): Promise<LegacyTable | null> {
  if (!existsSync(file)) {
    return null;
  }
  const module = (await import(pathToFileURL(file).href)) as Partial<LegacyTable>;
  if (typeof module.legacyAddress !== "function" || module.SETTINGS_ADDRESSES === undefined) {
    throw new Error(
      `${file} no longer exports SETTINGS_ADDRESSES and legacyAddress; update e2e/sweep/routeList.ts`,
    );
  }
  return module as LegacyTable;
}

/**
 * The settings sections' addresses: the new ones of the redirect table once it exists, else
 * `/settings/<id>` for each section the settings page is built from (sections.ts).
 */
export function settingsAddresses(legacy: LegacyTable | null): string[] {
  if (legacy !== null) {
    return [...new Set(Object.values(legacy.SETTINGS_ADDRESSES))].sort();
  }
  return settingsSectionIds().map((id) => `/settings/${id}`);
}

/** The section ids of the settings page, read from sections.ts. */
export function settingsSectionIds(): string[] {
  const text = readFileSync(join(SRC, "features", "settings", "sections.ts"), "utf8");
  return [...text.matchAll(/^ {4}id: "([\w-]+)",$/gm)].map((match) => match[1] ?? "");
}
