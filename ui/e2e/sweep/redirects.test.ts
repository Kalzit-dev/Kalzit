import { describe, expect, it } from "vitest";
import { type AppRoute, appRoutes } from "../support/routes";
import {
  judgeRedirect,
  type Landed,
  openedAddress,
  PROBE_HASH,
  REDIRECTS,
  type RedirectCase,
  redirectCases,
} from "./redirects";
import { type LegacyTable, loadLegacyTable, PLACEHOLDER_IDS } from "./routeList";

const IDS = PLACEHOLDER_IDS;

const route = (pattern: string, extra: Partial<AppRoute> = {}): AppRoute => ({
  name: pattern,
  pattern,
  guarded: true,
  redirectOnly: true,
  legacy: false,
  file: "features/admin/routes.tsx",
  ...extra,
});

const TABLE: LegacyTable = {
  SETTINGS_ADDRESSES: { profile: "/account/profile" },
  legacyAddress: (path) =>
    ({
      "/admin/teams/team1": "/admin/org/teams/team1",
      "/settings/profile": "/account/profile",
      "/settings/plugins/dev.app": "/admin/server/plugins/dev.app",
    })[path],
};

describe("redirectCases", () => {
  it("takes a route's own redirect from REDIRECTS, with the ids filled in", () => {
    const { cases, problems } = redirectCases(
      [
        route("/admin/server/organizations/$orgId/roles"),
        route("/admin/teams", { redirectOnly: false }),
      ],
      IDS,
      null,
    );
    expect(problems).toEqual(
      // The other entries of REDIRECTS have no route in this small router.
      Object.keys(REDIRECTS)
        .filter((pattern) => pattern !== "/admin/server/organizations/$orgId/roles")
        .map((pattern) => expect.stringContaining(`${pattern}: in REDIRECTS, but the router`)),
    );
    expect(cases).toEqual([
      expect.objectContaining({
        from: "/admin/server/organizations/org1/roles",
        to: "/admin/server/organizations/org1",
        search: { tab: "roles" },
      }),
    ]);
  });

  it("names a redirecting route without a rule", () => {
    const { problems } = redirectCases([route("/old/place")], IDS, null);
    expect(problems).toContainEqual(
      expect.stringContaining("/old/place (features/admin/routes.tsx): redirects"),
    );
  });

  it("asks the table for routes that go through it, and adds the table's earlier addresses", () => {
    const { cases, problems } = redirectCases(
      [route("/admin/teams/$teamId", { legacy: true })],
      IDS,
      TABLE,
    );
    expect(problems.filter((line) => !line.includes("in REDIRECTS, but the router"))).toEqual([]);
    expect(cases.map((one) => [one.from, one.to, one.keepsSearch, one.keepsHash])).toEqual([
      ["/admin/teams/team1", "/admin/org/teams/team1", true, true],
      ["/settings/plugins/dev.app", "/admin/server/plugins/dev.app", true, true],
      ["/settings/profile", "/account/profile", true, true],
    ]);
  });

  it("refuses a route that goes through the table while the table is missing", () => {
    const { problems } = redirectCases([route("/admin/teams", { legacy: true })], IDS, null);
    expect(problems).toContainEqual(expect.stringContaining("redirectLegacy without legacy.ts"));
  });

  it("covers every redirecting route of the router, with no stale rule", async () => {
    const { cases, problems } = redirectCases(appRoutes(), IDS, await loadLegacyTable());
    expect(problems).toEqual([]);
    expect(cases.length).toBeGreaterThan(0);
  });
});

describe("judgeRedirect", () => {
  const one: RedirectCase = {
    key: "/admin/settings",
    from: "/admin/settings",
    to: "/admin/org/general",
    probe: "sweep-probe=1",
    search: {},
    keepsSearch: true,
    keepsHash: true,
    guarded: true,
  };
  const landed: Landed = {
    pathname: "/admin/org/general",
    search: "?sweep-probe=1",
    hash: PROBE_HASH,
    historyLength: 2,
    directHistoryLength: 2,
  };

  it("opens the earlier address with the probe query and hash", () => {
    expect(openedAddress(one)).toBe("/admin/settings?sweep-probe=1#sweep-probe");
  });

  it("passes a redirect that kept everything and replaced its entry", () => {
    expect(judgeRedirect(one, landed)).toEqual([]);
  });

  it("names each fault: wrong place, lost query, lost hash, extra entry", () => {
    expect(
      judgeRedirect(one, {
        pathname: "/settings/organization",
        search: "",
        hash: "",
        historyLength: 3,
        directHistoryLength: 2,
      }),
    ).toEqual([
      "/admin/settings: landed on /settings/organization, expected /admin/org/general",
      '/admin/settings: the query sweep-probe=1 was lost (landed with "")',
      '/admin/settings: the hash #sweep-probe was lost (landed with "")',
      "/admin/settings: history holds 3 entries, opening the new address directly 2: the redirect did not replace",
    ]);
  });

  it("holds a query the redirect sets itself, and lets a declared drop pass", () => {
    const tab = { ...one, search: { tab: "roles" }, keepsSearch: false, keepsHash: false };
    expect(judgeRedirect(tab, { ...landed, search: "?tab=roles", hash: "" })).toEqual([]);
    expect(judgeRedirect(tab, { ...landed, search: "?tab=teams", hash: "" })).toEqual([
      "/admin/settings: query tab=teams, expected roles",
    ]);
  });
});
