import type { AppRoute } from "../support/routes";
import type { CrawlIds, LegacyTable } from "./routeList";

/**
 * The redirect check (UI-14, docs/quality/sweep-088/plan.md 2.1): every earlier address of the
 * router lands on its new address, with the query and the hash kept and no extra history entry.
 * The cases come from the router: each route that only sends people on (`redirectOnly` in
 * support/routes.ts) and, once #618 is merged, every entry of its table of earlier settings
 * addresses (`src/features/settings/legacy.ts`). A route that redirects by itself needs an entry
 * in REDIRECTS; one that goes through the table needs none.
 */

/** Where a route that redirects by itself sends people. */
export interface RedirectRule {
  /** The new address, without query and hash. */
  to: (ids: CrawlIds) => string;
  /** The query the redirect sets itself (`?tab=roles`); compared value by value. */
  search?: Readonly<Record<string, string>>;
  /** The query the check opens the earlier address with; default `sweep-probe=1`. */
  probe?: string;
  keepsSearch: boolean;
  keepsHash: boolean;
  /** Why the query or the hash does not go along. Required when either is dropped. */
  reason?: string;
}

/** The routes that redirect by themselves, by pattern. A stale entry fails the list's test. */
export const REDIRECTS: Readonly<Record<string, RedirectRule>> = {
  "/account": {
    to: () => "/settings/profile",
    keepsSearch: false,
    keepsHash: true,
    reason: "keepHash only: the earlier page took no query; legacy.ts of #618 keeps both",
  },
  "/admin/settings": {
    to: () => "/settings/organization",
    keepsSearch: false,
    keepsHash: true,
    reason: "keepHash only: the earlier page took no query; legacy.ts of #618 keeps both",
  },
  "/admin/server/settings": {
    to: () => "/settings/appearance",
    keepsSearch: false,
    keepsHash: true,
    reason: "keepHash only: the earlier page took no query; legacy.ts of #618 keeps both",
  },
  "/admin/server/organizations/$orgId/roles": {
    to: (ids) => `/admin/server/organizations/${ids.orgId}`,
    search: { tab: "roles" },
    keepsSearch: false,
    keepsHash: false,
    reason: "the earlier list is a tab of the organization now; the tab is the query",
  },
  "/admin/server/organizations/$orgId/teams": {
    to: (ids) => `/admin/server/organizations/${ids.orgId}`,
    search: { tab: "teams" },
    keepsSearch: false,
    keepsHash: false,
    reason: "the earlier list is a tab of the organization now; the tab is the query",
  },
  "/alerting/silences/new": {
    to: () => "/alerting/silences",
    search: { create: "true" },
    keepsSearch: false,
    keepsHash: false,
    reason:
      "a notification's link: its ruleId becomes the dialog's rule, without one the dialog opens empty",
  },
  "/anmelden": {
    to: () => "/login",
    probe: "signedOut=true",
    keepsSearch: true,
    keepsHash: false,
    reason: "the identity provider's return address: the query carries the outcome, no hash",
  },
};

/** One earlier address and what it has to land on. */
export interface RedirectCase {
  /** The stable name in findings: the route pattern, or the earlier address for the table. */
  key: string;
  /** The earlier address, without query and hash. */
  from: string;
  /** The new address, without query and hash. */
  to: string;
  probe: string;
  search: Readonly<Record<string, string>>;
  keepsSearch: boolean;
  keepsHash: boolean;
  guarded: boolean;
}

const PROBE = "sweep-probe=1";

function fill(pattern: string, ids: CrawlIds): string {
  const values: Record<string, string> = {
    orgId: ids.orgId,
    teamId: ids.teamId,
    roleId: ids.roleId,
    userId: ids.userId,
    pluginId: ids.pluginId,
  };
  return pattern
    .split("/")
    .map((part) => (part.startsWith("$") ? (values[part.slice(1)] ?? `<${part}>`) : part))
    .join("/");
}

/**
 * The redirect cases of the router. `problems` names a redirecting route without a rule, a stale
 * or reasonless rule and a route that goes through a table that does not exist.
 */
export function redirectCases(
  routes: readonly AppRoute[],
  ids: CrawlIds,
  legacy: LegacyTable | null,
): { cases: RedirectCase[]; problems: string[] } {
  const problems: string[] = [];
  const cases: RedirectCase[] = [];
  const redirecting = routes.filter((route) => route.redirectOnly);
  for (const route of redirecting) {
    const from = fill(route.pattern, ids);
    if (from.includes("<$")) {
      problems.push(`${route.pattern} (${route.file}): no value for a parameter of the address`);
      continue;
    }
    if (route.legacy) {
      if (REDIRECTS[route.pattern] !== undefined) {
        problems.push(
          `${route.pattern}: goes through legacy.ts now; remove its entry from REDIRECTS in e2e/sweep/redirects.ts`,
        );
      }
      if (legacy === null) {
        problems.push(`${route.pattern} (${route.file}): redirectLegacy without legacy.ts`);
        continue;
      }
      const to = legacy.legacyAddress(from);
      if (to === undefined) {
        problems.push(`${route.pattern} (${route.file}): legacy.ts has no new address for ${from}`);
        continue;
      }
      cases.push(legacyCase(route.pattern, from, to, route.guarded));
      continue;
    }
    const rule = REDIRECTS[route.pattern];
    if (rule === undefined) {
      problems.push(
        `${route.pattern} (${route.file}): redirects, but REDIRECTS in e2e/sweep/redirects.ts does not say where to`,
      );
      continue;
    }
    if ((!rule.keepsSearch || !rule.keepsHash) && (rule.reason ?? "").trim() === "") {
      problems.push(`${route.pattern}: drops the query or the hash without a reason`);
    }
    cases.push({
      key: route.pattern,
      from,
      to: rule.to(ids),
      probe: rule.probe ?? PROBE,
      search: rule.search ?? {},
      keepsSearch: rule.keepsSearch,
      keepsHash: rule.keepsHash,
      guarded: route.guarded,
    });
  }
  const patterns = new Set(redirecting.map((route) => route.pattern));
  for (const pattern of Object.keys(REDIRECTS)) {
    if (!patterns.has(pattern)) {
      problems.push(
        `${pattern}: in REDIRECTS, but the router has no route that only redirects there; remove it`,
      );
    }
  }
  // The table's own earlier addresses beside the routes: each `/settings/<id>` and a plugin's
  // page below its section, which the catch-all `/settings/$` sends on.
  if (legacy !== null) {
    const earlier = [
      ...Object.keys(legacy.SETTINGS_ADDRESSES).map((id) => `/settings/${id}`),
      `/settings/plugins/${ids.pluginId}`,
    ];
    for (const from of earlier) {
      const to = legacy.legacyAddress(from);
      if (to === undefined) {
        problems.push(`${from}: legacy.ts has no new address for it`);
      } else {
        cases.push(legacyCase(from, from, to, true));
      }
    }
  }
  cases.sort((a, b) => a.key.localeCompare(b.key));
  return { cases, problems };
}

/** The table's promise: the new address with the query and the hash as they came. */
function legacyCase(key: string, from: string, to: string, guarded: boolean): RedirectCase {
  return { key, from, to, probe: PROBE, search: {}, keepsSearch: true, keepsHash: true, guarded };
}

/** What the browser showed after opening an earlier address. */
export interface Landed {
  pathname: string;
  search: string;
  hash: string;
  /** `history.length` after the redirect, and after opening the new address directly. */
  historyLength: number;
  directHistoryLength: number;
}

export const PROBE_HASH = "#sweep-probe";

/** The address the check opens for a case. */
export const openedAddress = (one: RedirectCase) => `${one.from}?${one.probe}${PROBE_HASH}`;

/**
 * The verdict for one case: empty when it landed as promised, else one line per fault. Pure, so
 * the unit tests hold it (redirects.test.ts).
 */
export function judgeRedirect(one: RedirectCase, landed: Landed): string[] {
  const faults: string[] = [];
  const at = (what: string) => `${one.key}: ${what}`;
  if (landed.pathname.replace(/(.)\/$/, "$1") !== one.to) {
    faults.push(at(`landed on ${landed.pathname}, expected ${one.to}`));
  }
  const query = new URLSearchParams(landed.search);
  for (const [name, value] of Object.entries(one.search)) {
    if (query.get(name) !== value) {
      faults.push(at(`query ${name}=${query.get(name) ?? "(none)"}, expected ${value}`));
    }
  }
  const probe = new URLSearchParams(one.probe);
  const kept = [...probe].every(([name, value]) => query.get(name) === value);
  if (one.keepsSearch && !kept) {
    faults.push(at(`the query ${one.probe} was lost (landed with "${landed.search}")`));
  }
  if (one.keepsHash && landed.hash !== PROBE_HASH) {
    faults.push(at(`the hash ${PROBE_HASH} was lost (landed with "${landed.hash}")`));
  }
  if (landed.historyLength !== landed.directHistoryLength) {
    faults.push(
      at(
        `history holds ${landed.historyLength} entries, opening the new address directly ${landed.directHistoryLength}: the redirect did not replace`,
      ),
    );
  }
  return faults;
}
