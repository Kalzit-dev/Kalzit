import { describe, expect, it } from "vitest";
import { firstLine } from "./crawler";
import type { CrawlTarget } from "./routeList";
import {
  cellKey,
  changedAreas,
  gateTargets,
  stageBatches,
  stageStates,
  stageVariants,
} from "./select";
import { variantKey } from "./variants";

const target = (key: string, area: string, guarded = true): CrawlTarget => ({
  key,
  pattern: key,
  path: key.replace(/\$\w+/g, "x"),
  guarded,
  area,
  file: `features/${area}/routes.tsx`,
});

const TARGETS = [
  target("/admin/org/members", "admin"),
  target("/admin/org/teams/$teamId", "admin"),
  target("/alerting", "alerting"),
  target("/alerting/rules/$ruleId", "alerting"),
  target("/dashboards", "dashboards"),
  target("/login", "app", false),
];

describe("changedAreas", () => {
  it("names the feature folders a change touches", () => {
    expect(
      changedAreas([
        "ui/src/features/admin/org/Members.tsx",
        "ui/src/features/alerting/api.ts",
        "docs/quality/sweep-088/ui.md",
        "ui/e2e/alerting.spec.ts",
      ]),
    ).toEqual({ areas: new Set(["admin", "alerting"]), shared: false });
  });

  it("takes the shell, the kit, the server and the crawler itself as shared", () => {
    for (const file of [
      "ui/src/components/Button.tsx",
      "ui/src/styles/tokens.css",
      "server/src/routes/dashboards.rs",
      "ui/e2e/sweep/select.ts",
      "ui/e2e/support/test.ts",
      "ui/e2e/crawl.spec.ts",
      "ui/package.json",
      "tools/local-ci/run.sh",
    ]) {
      expect(changedAreas([file]).shared, file).toBe(true);
    }
  });

  it("finds no page in documentation and other tools", () => {
    expect(changedAreas(["README.md", "docs/PLAN.md", "tools/roadmap/build.mjs"])).toEqual({
      areas: new Set(),
      shared: false,
    });
  });
});

describe("gateTargets", () => {
  it("opens every route of the changed areas", () => {
    const chosen = gateTargets(TARGETS, { areas: new Set(["alerting"]), shared: false });
    expect(chosen.map((one) => one.key)).toEqual(["/alerting", "/alerting/rules/$ruleId"]);
  });

  it("adds one route per other area, one without parameters, when shared code changed", () => {
    const chosen = gateTargets(TARGETS, { areas: new Set(["alerting"]), shared: true });
    expect(chosen.map((one) => one.key)).toEqual([
      "/admin/org/members",
      "/alerting",
      "/alerting/rules/$ruleId",
      "/dashboards",
      "/login",
    ]);
  });

  it("opens nothing for a change no page shows", () => {
    expect(gateTargets(TARGETS, { areas: new Set(), shared: false })).toEqual([]);
  });
});

describe("stages", () => {
  it("gate: light and dark at 360 and 1280 in English, loaded only (plan 3.4, D4)", () => {
    expect(stageVariants("gate").loaded.map(variantKey)).toEqual([
      "light-en-360",
      "light-en-1280",
      "dark-en-360",
      "dark-en-1280",
    ]);
    expect(stageStates("gate")).toEqual([]);
  });

  it("full: light and dark at five widths in both languages; three states at 1280", () => {
    const { loaded, states } = stageVariants("full");
    expect(loaded).toHaveLength(2 * 5 * 2);
    expect(states.map(variantKey)).toEqual([
      "light-en-1280",
      "light-de-1280",
      "dark-en-1280",
      "dark-de-1280",
    ]);
    expect(stageStates("full")).toEqual(["empty", "error", "loading"]);
  });

  it("nightly: the full stage plus the other six theme settings at 1280, and every state", () => {
    const { loaded } = stageVariants("nightly");
    expect(loaded).toHaveLength(20 + 6 * 2);
    expect(new Set(loaded.map((one) => one.theme))).toEqual(
      new Set([
        "light",
        "paper",
        "calcite",
        "dark",
        "graphite",
        "night",
        "contrast",
        "forced-colors",
      ]),
    );
    expect(stageStates("nightly")).toEqual([
      "empty",
      "error",
      "forbidden",
      "unreachable",
      "loading",
    ]);
  });

  it("batches one variant and one state each; states only behind the sign-in", () => {
    const batches = stageBatches("full", TARGETS);
    expect(batches).toHaveLength(20 + 3 * 4);
    const loaded = batches.filter((batch) => batch.state === "loaded");
    expect(loaded.every((batch) => batch.targets.length === TARGETS.length)).toBe(true);
    const empty = batches.find((batch) => batch.state === "empty");
    expect(empty?.targets.map((one) => one.key)).not.toContain("/login");
    expect(stageBatches("gate", [])).toEqual([]);
  });

  it("names a cell by route key, variant and state, never by an id", () => {
    const [batch] = stageBatches("gate", TARGETS);
    if (batch === undefined) throw new Error("no batch");
    expect(
      cellKey({ target: TARGETS[1] as CrawlTarget, variant: batch.variant, state: "loaded" }),
    ).toBe("/admin/org/teams/$teamId | light-en-360 | loaded");
  });
});

describe("crawler", () => {
  it("keeps the first line of an error", () => {
    expect(firstLine(new Error("Timed out\n  at page.goto"))).toBe("Timed out");
    expect(firstLine("plain")).toBe("plain");
  });
});
