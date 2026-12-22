import { request } from "@playwright/test";
import { Api, baseUrl, OWNER, SQL } from "./support/api";
import { graphDashboard, PLUGIN_BINARY } from "./support/glitch-states";
import { writeGuardSeed } from "./support/guard-server";
import { seedRoutes } from "./support/routeSeed";
import { SWEEP_MODE } from "./support/sweep-mode";
import { expect, test } from "./support/test";

/**
 * The guard server's seed (support/guard-server.ts), in the setup project beside the first run:
 * the owner, the route seed's world and records, and what the measured pages show besides, each
 * made once and in this order, so every run of the guard specs sees the same server. Nothing
 * else writes to it; the guard specs only read and open things.
 */
test.use({ guardServer: true });
test.describe.configure({ mode: "serial" });

/**
 * The rules' timing here: evaluated within seconds, before the guard specs start, over a day, so
 * the fixture's rows (the six hours before the run) stay in range and every rule keeps its state
 * for the whole run.
 */
const RULE_TIMING = { intervalSecs: 10, rangeSecs: 86_400 };
const EVALUATED_MS = 60_000;

interface RuleState {
  id: string;
  name: string;
  state: string | null;
  lastEvaluatedAt: number | null;
}

test("the guard server is set up and seeded", { tag: "@smoke" }, async () => {
  test.setTimeout(180_000);
  const api = await request.newContext({ baseURL: baseUrl() });
  try {
    const setup = await api.post("/api/setup", {
      data: {
        token: process.env.KALZIT_E2E_SETUP_TOKEN ?? "",
        orgName: OWNER.orgName,
        name: OWNER.name,
        email: OWNER.email,
        password: OWNER.password,
      },
    });
    expect(setup.ok(), await setup.text()).toBe(true);
  } finally {
    await api.dispose();
  }

  const owner = await Api.owner();
  try {
    // Pinned for this server only: the shortest rule interval, so the rules below are evaluated
    // within the setup.
    const settings = (await (await owner.context.get("/api/admin/settings")).json()) as {
      items: { key: string; version: number }[];
    };
    const interval = settings.items.find((item) => item.key === "alerting.min_interval_secs");
    const pinned = await owner.context.patch("/api/admin/settings/alerting.min_interval_secs", {
      data: { value: RULE_TIMING.intervalSecs, version: interval?.version ?? 0 },
    });
    expect(pinned.ok(), await pinned.text()).toBe(true);
  } finally {
    await owner.dispose();
  }

  const { world, extras } = await seedRoutes(RULE_TIMING);

  const seeded = await Api.owner();
  try {
    const org = (path: string) => `/api/orgs/${seeded.orgId}${path}`;
    // Beside the route seed's rule (OK): one that fires on the dashboard's panel and one without
    // data, so the rule list, the history, the policy tree and the panel badges hold all three.
    for (const rule of [
      {
        name: "Umsatz der Region Nord über null",
        query: { query: { sql: SQL.series }, steps: [], variables: { region: "Nord" } },
        condition: { op: "gt", value: 0 },
        labels: { team: "vertrieb" },
        dashboardId: world.dashboardId,
        panelId: "p1",
      },
      {
        name: "Umsatz einer Region ohne Daten",
        query: {
          query: { sql: "SELECT ts AS time, amount FROM sales WHERE 1 = 0" },
          steps: [],
          variables: {},
        },
        condition: { op: "gt", value: 0 },
        labels: {},
      },
    ]) {
      const created = await seeded.context.post(org("/alerting/rules"), {
        data: {
          ...rule,
          datasourceId: world.sourceId,
          reduce: { shape: "frame", function: "max" },
          ...RULE_TIMING,
        },
      });
      expect(created.status(), await created.text()).toBe(201);
    }

    // One dashboard in the trash, for its page.
    const trashed = await seeded.createDashboard({
      schemaVersion: 1,
      title: "Alte Übersicht der Regionen",
      timeRange: { from: "now-6h", to: "now" },
      panels: [],
    });
    await seeded.trashDashboard(trashed);

    // The layout rules' team page: a team with a long name and nobody in it yet.
    const layoutTeamId = await seeded.createTeam("Plattform und Betrieb der Regionen", []);

    // A colleague, as on any server in use: with the owner alone the shell shows "First steps"
    // beside every page.
    await seeded.createMember("Erika Editor", "editor");

    // The test plugin, its trusted key, its source and the graph dashboard, when it was built.
    const graphDashboardId = PLUGIN_BINARY === "" ? null : await graphDashboard();

    // Every dashboard opened once, so Start's "Recently opened" holds all of them from the start
    // (fewer than its eight cards): the guard specs' own visits only change their order.
    for (const id of [
      world.dashboardId,
      world.managedDashboardId,
      extras.importedDashboardId,
      extras.traceDashboardId,
      ...(graphDashboardId === null ? [] : [graphDashboardId]),
    ]) {
      const viewed = await seeded.context.post(org(`/dashboards/${id}/views`));
      expect(viewed.ok(), await viewed.text()).toBe(true);
    }

    // No contact point at the root: the firing rule's group sends nothing, so the history gets
    // no deliveries (and their retries) while the guard specs run.
    const policies = (await (await seeded.context.get(org("/alerting/policies"))).json()) as {
      items: { isRoot: boolean; effective: { contactPointIds: string[] } }[];
    };
    expect(policies.items.find((one) => one.isRoot)?.effective.contactPointIds).toEqual([]);

    // Every rule evaluated, in the state it keeps: the history holds its first changes, and the
    // pages show the same states in every run.
    await expect
      .poll(
        async () => {
          const answer = (await (await seeded.context.get(org("/alerting/rules"))).json()) as {
            items: RuleState[];
          };
          return answer.items
            .map((one) => `${one.lastEvaluatedAt === null ? "waiting" : one.state}`)
            .sort();
        },
        { timeout: EVALUATED_MS, intervals: [1_000] },
      )
      .toEqual(["firing", "no_data", "ok"]);

    // The UI sweep in German: the same owner, so the lists stay as they are, in German.
    if (SWEEP_MODE.language === "de") {
      const german = await seeded.context.patch("/api/me/preferences", {
        data: { language: "de" },
      });
      expect(german.ok(), await german.text()).toBe(true);
    }

    writeGuardSeed({ graphDashboardId, layoutTeamId, orgId: seeded.orgId });
  } finally {
    await seeded.dispose();
  }
});
