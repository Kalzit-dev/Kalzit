import { join } from "node:path";
import type { Page } from "@playwright/test";
import type { BackupRun, BackupsView } from "../src/features/settings/backupsApi";
import { Api, fixturesDir, OWNER, SQL, unique } from "./support/api";
import { THRESHOLDS } from "./support/glitches";
import { t } from "./support/i18n";
import { expect, test } from "./support/test";

/*
 * Pages whose parts load on their own, with every answer of the server on its way for a time of
 * its own: nothing that already shows may be pushed down. The glitch sentinels report such shifts
 * in every test, but on a fast server most answers arrive in one frame and the page looks still;
 * here they never do, so the result does not depend on the machine.
 */

const STEP_MS = 120;
const STEPS = 8;
/** No request for this long: the page has what it asked for. */
const QUIET_MS = 600;

const WIDTHS = [
  { width: 360, height: 800 },
  { width: 1280, height: 800 },
] as const;

const DAY = 24 * 3_600_000;
const NOW = Date.UTC(2026, 9, 15, 9, 0);

const RUN: BackupRun = {
  id: "b1",
  kind: "scheduled",
  targetKind: "local",
  status: "succeeded",
  fileName: "kalzit-2026-10-15.kzb",
  sizeBytes: 48_000_000,
  reason: null,
  detail: null,
  startedBy: null,
  startedAt: NOW - DAY / 2,
  finishedAt: NOW - DAY / 2 + 4_000,
};

/** Backups with a target and runs, which need a folder the server may write to. */
const BACKUPS: BackupsView = {
  databaseIncluded: true,
  database: "sqlite",
  target: { kind: "local", path: "/var/backups/kalzit" },
  hasSecret: false,
  version: 1,
  schedule: {
    enabled: true,
    intervalHours: 24,
    keepCount: 14,
    encrypt: true,
    nextRunAt: NOW + DAY / 2,
  },
  lastRun: RUN,
};

interface Answer {
  path: RegExp;
  json: unknown;
}

interface Load {
  /** The sum of all shifts without input. */
  total: number;
  /** Each shift with what moved. */
  parts: string[];
}

/** Opens `path` with the server's answers spread over time, and measures what moved. */
async function shiftsOf(
  page: Page,
  path: string,
  ready: () => Promise<void>,
  answers: readonly Answer[] = [],
): Promise<Load> {
  let asked = 0;
  let open = 0;
  let last = Date.now();
  await page.route(/\/api\//, async (route) => {
    if (route.request().method() !== "GET") {
      await route.continue();
      return;
    }
    const wait = ((asked++ * 5) % STEPS) * STEP_MS;
    open += 1;
    await new Promise((resolve) => setTimeout(resolve, wait));
    const { pathname } = new URL(route.request().url());
    const answer = answers.find((one) => one.path.test(pathname));
    if (answer === undefined) {
      await route.continue();
    } else {
      await route.fulfill({ json: answer.json });
    }
    open -= 1;
    last = Date.now();
  });
  await page.goto(path);
  await ready();
  await expect
    .poll(() => open === 0 && Date.now() - last > QUIET_MS, { timeout: 30_000 })
    .toBe(true);
  return page.evaluate(
    () =>
      new Promise<Load>((resolve) => {
        interface Shift extends PerformanceEntry {
          value: number;
          hadRecentInput: boolean;
          sources?: { node?: Node | null; previousRect: DOMRect; currentRect: DOMRect }[];
        }
        const shifts: Shift[] = [];
        new PerformanceObserver((list) => {
          shifts.push(...(list.getEntries() as Shift[]));
        }).observe({ type: "layout-shift", buffered: true });
        const name = (node: Node | null | undefined) => {
          const element = node instanceof Element ? node : node?.parentElement;
          return element == null
            ? "(gone)"
            : `${element.tagName.toLowerCase()}.${element.getAttribute("class") ?? ""}`;
        };
        // The buffered entries arrive with the observer's first call, after this task.
        setTimeout(() => {
          const counted = shifts.filter((shift) => !shift.hadRecentInput);
          resolve({
            total: counted.reduce((sum, shift) => sum + shift.value, 0),
            parts: counted.map((shift) => {
              const moved = (shift.sources ?? [])
                .slice(0, 3)
                .map(
                  (one) =>
                    `${name(one.node)} y ${Math.round(one.previousRect.y)} to ${Math.round(one.currentRect.y)}`,
                );
              return `${shift.value.toFixed(3)} (${moved.join("; ")})`;
            }),
          });
        }, 100);
      }),
  );
}

let owner: Api;
let ruleId = "";
let viewer: { email: string; password: string };

test.beforeAll(async ({ world }) => {
  owner = await Api.owner();
  viewer = await owner.createMember(unique("Vera Viewer"), "viewer");
  // A source of its own: opting in the shared one would change what other specs see.
  const watched = await owner.createSqliteSource(
    unique("Überwacht"),
    join(fixturesDir(), "sales.db"),
  );
  const alerting = await owner.context.put(
    `/api/orgs/${owner.orgId}/datasources/${watched}/alerting`,
    { data: { enabled: true } },
  );
  expect(alerting.ok(), await alerting.text()).toBe(true);
  await owner.createAnalysis({
    schemaVersion: 1,
    title: unique("Umsatz je Region"),
    timeRange: { from: "now-1h", to: "now" },
    targets: [{ refId: "A", datasourceId: world.sourceId, query: { sql: SQL.regions } }],
    steps: [],
    visualization: { type: "table", options: {} },
  });
  const rule = await owner.context.post(`/api/orgs/${owner.orgId}/alerting/rules`, {
    data: {
      name: unique("Umsatz Nord"),
      datasourceId: watched,
      query: { query: { sql: SQL.series }, steps: [], variables: { region: "Nord" } },
      reduce: { shape: "frame", function: "max" },
      condition: { op: "gt", value: 1_000_000 },
      labels: {},
    },
  });
  expect(rule.ok(), await rule.text()).toBe(true);
  ruleId = ((await rule.json()) as { id: string }).id;
});

test.afterAll(async () => {
  await owner.context.delete(`/api/orgs/${owner.orgId}/alerting/rules/${ruleId}`);
  await owner.dispose();
});

interface Case {
  name: string;
  path: (sourceId: string) => string;
  viewer?: boolean;
  answers?: readonly Answer[];
  ready: (page: Page) => Promise<void>;
}

const heading = (key: string) => (page: Page) =>
  expect(page.getByRole("heading", { name: t(key), exact: true }).first()).toBeVisible();

const CASES: readonly Case[] = [
  {
    name: "Start",
    path: () => "/",
    ready: async (page) => {
      await heading("shell.start.recent")(page);
      await heading("shell.start.hints")(page);
    },
  },
  {
    name: "audit log",
    path: () => "/admin/org/audit",
    ready: (page) =>
      expect(page.getByRole("button", { name: t("admin.audit.export.button") })).toBeVisible(),
  },
  {
    name: "server audit log",
    path: () => "/admin/server/audit",
    ready: (page) =>
      expect(page.getByRole("button", { name: t("admin.audit.export.button") })).toBeVisible(),
  },
  { name: "usage", path: () => "/admin/org/usage", ready: heading("usage.unused.title") },
  {
    name: "Explore",
    path: (sourceId) => `/explore?source=${sourceId}`,
    ready: (page) => expect(page.locator(".help-start__footer")).toBeVisible(),
  },
  {
    name: "saved explorations",
    path: () => "/explore/saved",
    ready: heading("analyses.list.title"),
  },
  {
    name: "About as a viewer",
    path: () => "/admin/server/about",
    viewer: true,
    ready: heading("settings.about.license"),
  },
  {
    name: "rule editor",
    path: () => `/alerting/rules/${ruleId}/edit`,
    ready: (page) => expect(page.locator(".rule-editor .cm-editor").first()).toBeVisible(),
  },
  {
    name: "backups in use",
    path: () => "/admin/server/backups",
    answers: [
      { path: /\/backups$/, json: BACKUPS },
      { path: /\/backups\/runs$/, json: { items: [RUN, { ...RUN, id: "b0" }] } },
    ],
    ready: heading("serverAdmin.backup.runs"),
  },
];

for (const one of CASES) {
  for (const size of WIDTHS) {
    test(`${one.name} at ${size.width} px: nothing moves while the answers arrive`, async ({
      pageAs,
      world,
    }) => {
      const who = one.viewer === true ? viewer : OWNER;
      const page = await pageAs(who.email, who.password, { viewport: size });
      const load = await shiftsOf(
        page,
        one.path(world.sourceId),
        () => one.ready(page),
        one.answers,
      );
      test.info().annotations.push({ type: "layout shift", description: load.total.toFixed(3) });
      expect(load.total, load.parts.join("\n")).toBeLessThan(THRESHOLDS.layoutShift);
    });
  }
}
