import { describe, expect, it } from "vitest";
import { type AppRoute, appRoutes } from "../support/routes";
import {
  areaOf,
  crawlTargets,
  type LegacyTable,
  loadLegacyTable,
  ownerOf,
  PLACEHOLDER_IDS,
  settingsAddresses,
  staleEntries,
} from "./routeList";

const IDS = PLACEHOLDER_IDS;

const route = (pattern: string, extra: Partial<AppRoute> = {}): AppRoute => ({
  name: pattern,
  pattern,
  guarded: true,
  redirectOnly: false,
  legacy: false,
  file: "features/admin/routes.tsx",
  ...extra,
});

describe("crawlTargets", () => {
  it("fills parameters from the seed and names a route by its pattern", () => {
    const { targets, problems } = crawlTargets(
      [route("/admin/teams/$teamId"), route("/dashboards/$dashboardId/panels/$panelId/edit")],
      IDS,
      [],
    );
    expect(problems).toEqual([]);
    expect(targets.map((one) => [one.key, one.path])).toEqual([
      ["/admin/teams/$teamId", "/admin/teams/team1"],
      ["/dashboards/$dashboardId/panels/$panelId/edit", "/dashboards/dash1/panels/p1/edit"],
    ]);
  });

  it("names a parameter it has no value for", () => {
    const { targets, problems } = crawlTargets([route("/things/$thingId")], IDS, []);
    expect(targets).toEqual([]);
    expect(problems).toEqual([expect.stringContaining("no value for $thingId")]);
  });

  it("gives a section route the sections that match it, each by its address", () => {
    const sections = ["/admin/org/general", "/admin/org/ai", "/account/profile"];
    const { targets, problems } = crawlTargets([route("/admin/org/$section")], IDS, sections);
    expect(problems).toEqual([]);
    expect(targets.map((one) => one.key)).toEqual(["/admin/org/ai", "/admin/org/general"]);
  });

  it("leaves an address to the more specific route that owns it", () => {
    const sections = ["/admin/server/updates", "/admin/server/mail"];
    const { targets } = crawlTargets(
      [route("/admin/server/$section"), route("/admin/server/updates")],
      IDS,
      sections,
    );
    expect(targets.map((one) => `${one.pattern} ${one.path}`)).toEqual([
      "/admin/server/$section /admin/server/mail",
      "/admin/server/updates /admin/server/updates",
    ]);
  });

  it("opens a catch-all at its start and skips the routes that only redirect", () => {
    const { targets, problems } = crawlTargets(
      [route("/settings/$"), route("/admin/members", { redirectOnly: true })],
      IDS,
      [],
    );
    expect(problems).toEqual([]);
    expect(targets.map((one) => one.path)).toEqual(["/settings"]);
  });

  it("joins a layout and its index route of one pattern, guarded when either is", () => {
    const { targets } = crawlTargets(
      [route("/admin", { guarded: false }), route("/admin", { guarded: true })],
      IDS,
      [],
    );
    expect(targets).toHaveLength(1);
    expect(targets[0]?.guarded).toBe(true);
  });

  it("reports a section route no section reaches", () => {
    const { problems } = crawlTargets([route("/account/$section")], IDS, ["/admin/org/general"]);
    expect(problems).toEqual([expect.stringContaining("none of its addresses reaches it")]);
  });
});

describe("helpers", () => {
  it("areaOf names the feature folder", () => {
    expect(areaOf("features/plugins/apps/routes.tsx")).toBe("plugins");
    expect(areaOf("app/baseRoutes.tsx")).toBe("app");
  });

  it("ownerOf prefers fewer parameters", () => {
    expect(ownerOf("/alerting/rules/new", ["/alerting/rules/$ruleId", "/alerting/rules/new"])).toBe(
      "/alerting/rules/new",
    );
    expect(ownerOf("/nowhere", ["/alerting"])).toBeUndefined();
  });
});

describe("the router's own routes", () => {
  it("every route has an address, and no hand-written entry is stale", async () => {
    const legacy = await loadLegacyTable();
    const routes = appRoutes();
    const { targets, problems } = crawlTargets(routes, IDS, settingsAddresses(legacy));
    // A new route without a value for its parameter: add it to PARAMS or ROUTE_ADDRESSES.
    expect(problems).toEqual([]);
    expect(staleEntries(routes)).toEqual([]);
    const reached = new Set(targets.map((one) => one.pattern));
    const unreached = routes
      .filter((one) => !one.redirectOnly && !reached.has(one.pattern))
      .map((one) => one.pattern);
    expect(unreached).toEqual(["/anmelden/sso-test"]);
    // Keys hold no seeded id, so a finding keeps its name from run to run.
    for (const id of Object.values(IDS)) {
      expect(targets.filter((one) => one.key.split("/").includes(id))).toEqual([]);
    }
  });

  it("takes the settings sections from legacy.ts once it exists, else from sections.ts", () => {
    const table: LegacyTable = {
      SETTINGS_ADDRESSES: { profile: "/account/profile", about: "/admin/server/about" },
      legacyAddress: () => undefined,
    };
    expect(settingsAddresses(table)).toEqual(["/account/profile", "/admin/server/about"]);
    expect(settingsAddresses(null)).toContain("/settings/appearance");
  });

  it("a missing table is no table", async () => {
    expect(await loadLegacyTable("does-not-exist.ts")).toBeNull();
  });
});
