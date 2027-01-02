import { join } from "node:path";
import type { Page } from "@playwright/test";
import type { BackupRun, BackupsView } from "../src/features/settings/backupsApi";
import type { SwitchArea } from "../src/lib/switches";
import { Api, fixturesDir, OWNER, SQL, unique } from "./support/api";
import { pattern, t } from "./support/i18n";
import { enableSwitches } from "./support/switches";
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

/**
 * What a page may move in all, as the browser's sum of layout shifts. Far below the sentinels'
 * limit (0.1): the pages stand still (0.000, About 0.001 at 1280 px), and what they moved by
 * before they were fixed lies above (0.013 to 0.31), so one part that jumps again fails here.
 */
const STILL = 0.005;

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

/** More tables than Explore's schema list shows at all, so it ends in "n more". */
const TABLES = {
  kind: "tables",
  tables: Array.from({ length: 70 }, (_, index) => ({
    name: `table_${index + 1}`,
    columns: [{ name: "amount", type: "REAL" }],
  })),
};

/** The tags of a trace source, which has a form of its own in place of a query's text. */
const TAGS = { kind: "labels", labels: ["resource.service.name", "name"], values: {} };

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
  held?: RegExp,
): Promise<Load> {
  let asked = 0;
  let open = 0;
  let last = Date.now();
  await page.route(/\/api\//, async (route) => {
    if (route.request().method() !== "GET") {
      await route.continue();
      return;
    }
    const { pathname } = new URL(route.request().url());
    const step = (asked++ * 5) % STEPS;
    const wait = (held?.test(pathname) === true ? 2 * STEPS : step) * STEP_MS;
    open += 1;
    await new Promise((resolve) => setTimeout(resolve, wait));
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
  return movedOn(page);
}

/** What moved on the page since it opened. */
function movedOn(page: Page): Promise<Load> {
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
let reportId = "";
let dashboardId = "";
let teamId = "";
let tracesId = "";
let viewer: { id: string; email: string; password: string };
/** What this file made on the shared server, to delete in this order. */
const made: string[] = [];

test.beforeAll(async ({ world }) => {
  owner = await Api.owner();
  dashboardId = world.dashboardId;
  const org = `/api/orgs/${owner.orgId}`;
  viewer = await owner.createMember(unique("Vera Viewer"), "viewer");
  // Out of the organization: deleting the account itself takes an admin with a second factor.
  made.unshift(`${org}/members/${viewer.id}`);
  teamId = await owner.createTeam(unique("Vertrieb"), [viewer.id]);
  made.unshift(`${org}/teams/${teamId}`);
  // A source of its own: opting in the shared one would change what other specs see.
  const watched = await owner.createSqliteSource(
    unique("Überwacht"),
    join(fixturesDir(), "sales.db"),
  );
  made.unshift(`${org}/datasources/${watched}`, `${org}/datasources/${watched}/purge`);
  // Nothing listens there: the page gets the tags from the test.
  tracesId = await owner.createSource(unique("Tempo"), "tempo", { url: "http://127.0.0.1:3200" });
  made.unshift(`${org}/datasources/${tracesId}`, `${org}/datasources/${tracesId}/purge`);
  const alerting = await owner.context.put(`${org}/datasources/${watched}/alerting`, {
    data: { enabled: true },
  });
  expect(alerting.ok(), await alerting.text()).toBe(true);
  const analysis = await owner.createAnalysis({
    schemaVersion: 1,
    title: unique("Umsatz je Region"),
    timeRange: { from: "now-1h", to: "now" },
    targets: [{ refId: "A", datasourceId: world.sourceId, query: { sql: SQL.regions } }],
    steps: [],
    visualization: { type: "table", options: {} },
  });
  made.unshift(`${org}/analyses/${analysis}`, `${org}/analyses/${analysis}/purge`);
  // A search template: its row has a line more, which loads on its own.
  const template = await owner.createAnalysis({
    schemaVersion: 1,
    title: unique("Umsatz einer Region"),
    timeRange: { from: "now-1h", to: "now" },
    targets: [{ refId: "A", datasourceId: world.sourceId, query: { sql: SQL.regions } }],
    steps: [],
    visualization: { type: "table", options: {} },
    parameters: [{ name: "region", type: "string", label: "Region" }],
  });
  made.unshift(`${org}/analyses/${template}`, `${org}/analyses/${template}/purge`);
  const rule = await owner.context.post(`${org}/alerting/rules`, {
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
  made.unshift(`${org}/alerting/rules/${ruleId}`);
  const me = (await (await owner.context.get("/api/me")).json()) as { id: string };
  const report = await owner.context.post(`${org}/reports`, {
    data: {
      name: unique("Wochenbericht"),
      dashboardId: world.dashboardId,
      schedule: { kind: "weekly", time: "07:00", weekdays: ["mon"] },
      timeZone: "Europe/Berlin",
      formats: ["pdf"],
      language: "en",
      recipients: [{ userId: me.id }],
    },
  });
  expect(report.ok(), await report.text()).toBe(true);
  reportId = ((await report.json()) as { id: string }).id;
  made.unshift(`${org}/reports/${reportId}`);
});

test.afterAll(async () => {
  // Emptied: one worker may run this file more than once.
  for (const path of made.splice(0)) {
    const gone = await owner.context.delete(path);
    expect(gone.ok(), `${path}: ${await gone.text()}`).toBe(true);
  }
  await owner.dispose();
});

interface Case {
  name: string;
  path: (sourceId: string) => string;
  viewer?: boolean;
  /** Feature switches the page is behind. */
  switches?: SwitchArea[];
  answers?: readonly Answer[];
  /** The answer that comes when all others are there. */
  held?: RegExp;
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
    name: "Start made of blocks",
    path: () => "/",
    switches: ["start_blocks"],
    ready: async (page) => {
      await heading("start.block.favorites")(page);
      await heading("start.block.recents")(page);
    },
  },
  {
    name: "audit log",
    path: () => "/admin/org/audit",
    ready: (page) =>
      expect(page.getByRole("button", { name: t("admin.audit.older") })).toBeVisible(),
  },
  {
    name: "server audit log",
    path: () => "/admin/server/audit",
    ready: (page) =>
      expect(page.getByRole("button", { name: t("admin.audit.older") })).toBeVisible(),
  },
  { name: "usage", path: () => "/admin/org/usage", ready: heading("usage.unused.title") },
  {
    name: "Explore",
    path: (sourceId) => `/explore?source=${sourceId}`,
    answers: [{ path: /\/schema$/, json: TABLES }],
    ready: (page) => expect(page.locator(".help-start__footer")).toBeVisible(),
  },
  {
    name: "Explore with traces",
    path: () => `/explore?source=${tracesId}`,
    answers: [{ path: /\/schema$/, json: TAGS }],
    ready: async (page) => {
      await expect(page.locator(".trace-query__grid")).toBeVisible();
      await expect(page.locator(".help-start__footer")).toBeVisible();
    },
  },
  {
    name: "saved explorations",
    path: () => "/explore/saved",
    ready: (page) => expect(page.locator(".pattern-saved").first()).toBeVisible(),
  },
  {
    name: "saved explorations, the list last",
    path: () => "/explore/saved",
    held: /\/analyses$/,
    ready: (page) => expect(page.locator(".pattern-saved").first()).toBeVisible(),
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
    name: "rule",
    path: () => `/alerting/rules/${ruleId}`,
    ready: heading("alerting.overview.recent"),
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
  {
    name: "trusted plugin keys",
    path: () => "/admin/server/plugins#trust",
    ready: heading("plugins.trust.unsigned.title"),
  },
  {
    name: "new report",
    path: () => "/reports/new",
    ready: (page) => expect(page.locator(".report-editor__summary")).toBeVisible(),
  },
  {
    name: "new report for a dashboard",
    path: () => `/reports/new?dashboard=${dashboardId}`,
    ready: (page) => expect(page.locator(".report-editor__summary")).toBeVisible(),
  },
  {
    name: "report preview",
    path: () => `/reports/${reportId}/preview`,
    ready: (page) =>
      expect(page.getByText(pattern("reports.previewPage.drawn"))).toBeVisible({ timeout: 30_000 }),
  },
  {
    name: "network and HTTPS",
    path: () => "/admin/server/network",
    ready: heading("settings.acme.title"),
  },
  {
    name: "updates",
    path: () => "/admin/server/updates",
    ready: async (page) => {
      await expect(page.locator(".updates")).toBeVisible();
      await expect(page.locator(".setting-row").first()).toBeVisible();
    },
  },
  {
    name: "plugins",
    path: () => "/admin/server/plugins",
    ready: (page) => expect(page.getByText(t("plugins.allOrgs"), { exact: true })).toBeVisible(),
  },
  {
    name: "members",
    path: () => "/admin/org/members",
    ready: (page) =>
      expect(page.getByRole("table", { name: t("admin.members.cardTitle") })).toBeVisible(),
  },
  {
    name: "service accounts",
    path: () => "/admin/org/service-accounts",
    ready: heading("admin.serviceAccounts.scimTitle"),
  },
  {
    name: "team",
    path: () => `/admin/org/teams/${teamId}`,
    ready: heading("admin.teams.settings.title"),
  },
  {
    name: "organization's members",
    path: () => `/admin/server/organizations/${owner.orgId}?tab=members`,
    ready: (page) =>
      expect(page.getByRole("table", { name: t("admin.members.cardTitle") })).toBeVisible(),
  },
  {
    name: "organization's team",
    path: () => `/admin/server/organizations/${owner.orgId}/teams/${teamId}`,
    ready: heading("admin.teams.settings.title"),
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
      if (one.switches !== undefined) {
        await enableSwitches(page, ...one.switches);
      }
      const load = await shiftsOf(
        page,
        one.path(world.sourceId),
        () => one.ready(page),
        one.answers,
        one.held,
      );
      test.info().annotations.push({ type: "layout shift", description: load.total.toFixed(3) });
      expect(load.total, load.parts.join("\n")).toBeLessThan(STILL);
    });
  }
}

for (const size of WIDTHS) {
  test(`a query keeps its lines when the font of the code arrives at ${size.width} px`, async ({
    pageAs,
  }) => {
    const page = await pageAs(OWNER.email, OWNER.password, { viewport: size });
    let send = () => {};
    const slow = new Promise<void>((resolve) => {
      send = resolve;
    });
    await page.route(/jetbrains-mono-latin-wght-normal[^/]*\.woff2$/, async (route) => {
      await slow;
      await route.continue();
    });
    await page.goto(`/alerting/rules/${ruleId}/edit`);
    const text = page.locator(".rule-editor .cm-content").first();
    await expect(text).toContainText("ORDER BY");
    await text.scrollIntoViewIfNeeded();
    /** Where each token of the query stands in the editor, in tenths of a pixel. */
    const tokens = () =>
      text.evaluate((content) => {
        const box = content.getBoundingClientRect();
        const tenths = (value: number) => Math.round(value * 10) / 10;
        return [...content.querySelectorAll(".code-token")].map((token) => {
          const at = token.getBoundingClientRect();
          return {
            text: token.textContent,
            x: tenths(at.x - box.x),
            y: tenths(at.y - box.y),
            width: tenths(at.width),
            height: tenths(at.height),
          };
        });
      });
    const loaded = () =>
      page.evaluate(() =>
        [...document.fonts].some(
          (face) => face.family.includes("JetBrains Mono Variable") && face.status === "loaded",
        ),
      );
    expect(await loaded()).toBe(false);
    const before = await tokens();
    send();
    await expect.poll(loaded).toBe(true);
    // The browser draws the text in the new font in its next frame.
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    );
    const after = await tokens();
    expect(after.map((token) => token.text)).toEqual(before.map((token) => token.text));
    for (const [index, token] of after.entries()) {
      const was = before[index];
      for (const side of ["x", "y", "width", "height"] as const) {
        // Fonts are measured in whole or in parts of a pixel, depending on the system.
        expect(Math.abs(token[side] - (was?.[side] ?? 0)), `${token.text}: ${side}`).toBeLessThan(
          1,
        );
      }
    }
  });
}

test("Explore's slow schema waits out of sight only where it stands below the start help", async ({
  pageAs,
  world,
}) => {
  const page = await pageAs(OWNER.email, OWNER.password, { viewport: WIDTHS[1] });
  let answer = () => {};
  const slow = new Promise<void>((resolve) => {
    answer = resolve;
  });
  await page.route(/\/schema$/, async (route) => {
    await slow;
    await route.fulfill({ json: TABLES });
  });
  await page.goto(`/explore?source=${world.sourceId}`);
  await expect(page.locator(".help-start")).toBeVisible();
  const list = page.getByRole("region", { name: t("explore.schema.title") });
  // Beside the help it stands at once, and says that its names are on their way.
  await expect(list).toBeVisible();
  await expect(list.locator('[aria-busy="true"]')).toHaveCount(1);
  const before = await list.boundingBox();
  // In a narrow window it stands below the start help, which still grows.
  await page.setViewportSize({ width: 800, height: 800 });
  await expect(list).toBeHidden();
  answer();
  await expect(list).toBeVisible();
  await expect(list.getByText("table_1", { exact: true })).toBeVisible();
  await page.setViewportSize(WIDTHS[1]);
  await expect.poll(async () => (await list.boundingBox())?.y).toBe(before?.y);
});

for (const size of WIDTHS) {
  test(`the answer to a run in Explore moves nothing at ${size.width} px`, async ({
    pageAs,
    world,
  }) => {
    const page = await pageAs(OWNER.email, OWNER.password, { viewport: size });
    // Slower than the half second in which the browser takes a shift for the answer to a click.
    await page.route(/\/query$/, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1_200));
      await route.continue();
    });
    // A person who has seen no tip yet: the first result brings one.
    await page.route(/\/api\/me\/preferences$/, async (route) => {
      if (route.request().method() !== "GET") {
        await route.fallback();
        return;
      }
      const response = await route.fetch();
      const preferences = (await response.json()) as Record<string, unknown>;
      await route.fulfill({ response, json: { ...preferences, showTips: true, seenTips: [] } });
    });
    await page.goto(`/explore?source=${world.sourceId}`);
    const start = page.locator(".help-start").getByRole("button").first();
    await expect(start).toBeVisible();
    // What moves while the page itself loads is measured above; here it counts from the click.
    const loaded = await movedOn(page);
    await start.click();
    await expect(page.locator(".help-start")).toBeHidden();
    await expect(page.locator(".result-bar__size")).toBeVisible();
    await expect(page.getByRole("note")).toBeVisible();
    const all = await movedOn(page);
    const moved = all.total - loaded.total;
    test.info().annotations.push({ type: "layout shift", description: moved.toFixed(3) });
    expect(moved, all.parts.slice(loaded.parts.length).join("\n")).toBeLessThan(STILL);
  });
}

/** Folders at the top level, more than a side column shows without pushing down what follows. */
const FOLDERS = Array.from({ length: 12 }, (_, index) => ({
  id: `steady-${index}`,
  parentId: null,
  name: `Bereich ${index + 1}`,
  restricted: false,
  ownerTeam: null,
  teamSpace: false,
  version: 1,
  deletedAt: null,
}));

for (const display of ["list", "tiles"] as const) {
  for (const width of [360, 768, 1280, 1920]) {
    test(`dashboards as ${display} at ${width} px: nothing moves when the folders come last`, async ({
      pageAs,
    }) => {
      const page = await pageAs(OWNER.email, OWNER.password, { viewport: { width, height: 1024 } });
      const me = (await (await owner.context.get("/api/me")).json()) as { id: string };
      const stored = { key: `kalzit.dashboardsDisplay.${me.id}`, value: display };
      await page.addInitScript((one) => window.localStorage.setItem(one.key, one.value), stored);
      let answered = false;
      await page.route(/\/folders(\?|$)/, async (route) => {
        await new Promise((resolve) => setTimeout(resolve, 6 * STEP_MS));
        await route.fulfill({ json: { items: FOLDERS, nextCursor: null } });
        answered = true;
      });
      await page.goto("/dashboards");
      const item = display === "list" ? ".dashboard-row" : ".dashboard-tile";
      await expect(page.locator(item).first()).toBeVisible();
      await expect.poll(() => answered).toBe(true);
      if (width >= 768) {
        await expect(page.getByRole("treeitem", { name: "Bereich 12" })).toBeVisible();
      }
      const load = await movedOn(page);
      test.info().annotations.push({ type: "layout shift", description: load.total.toFixed(3) });
      expect(load.total, load.parts.join("\n")).toBeLessThan(STILL);
    });
  }
}

for (const size of WIDTHS) {
  test(`a handbook page at ${size.width} px: nothing moves while its text and pictures arrive`, async ({
    pageAs,
  }) => {
    const page = await pageAs(OWNER.email, OWNER.password, { viewport: size });
    // The text and the pictures are files of the app, which a server nearby gives in one frame.
    await page.route(/\/assets\/[^?]+\.(md|png|webp)$/, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 4 * STEP_MS));
      await route.continue();
    });
    const picture = page.locator(".hb-figure img").first();
    const load = await shiftsOf(page, "/handbook/dashboards", async () => {
      await expect(page.locator(".hb-footer")).toBeAttached();
      await expect
        .poll(() => picture.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth))
        .toBeGreaterThan(0);
    });
    test.info().annotations.push({ type: "layout shift", description: load.total.toFixed(3) });
    expect(load.total, load.parts.join("\n")).toBeLessThan(STILL);
  });
}
