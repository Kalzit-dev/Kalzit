import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { Locator, Page } from "@playwright/test";
import { checkoutTrace, TRACE_ID } from "../src/panels/trace/test/fixture";
import { Api, fixturesDir, OWNER, OWNER_DE, unique } from "./support/api";
import { t } from "./support/i18n";
import { expect, signInOwner, test } from "./support/test";

/**
 * What the panels draw from values that are out of the ordinary: falling times, numbers very close
 * together or very small, decimal buckets, long numbers and names. Each test belongs to a finding of
 * the bug hunt before 0.9.2 (docs/quality/ui/bughunt-092.md).
 */

const HOUR = 3_600_000;
const sqlTime = (ms: number) => new Date(ms).toISOString().replace("T", " ").replace("Z", "");

let sourceId = "";

test.use({ viewport: { width: 1600, height: 1000 } });

test.beforeAll(async () => {
  const file = join(fixturesDir(), `drawing-${process.pid}-${Date.now()}.db`);
  const db = new DatabaseSync(file);
  const now = Date.now();
  try {
    db.exec(`
      CREATE TABLE waves (ts DATETIME NOT NULL, a REAL, b REAL);
      CREATE TABLE nanos (ts DATETIME NOT NULL, v REAL);
      CREATE TABLE noise (ts DATETIME NOT NULL, v REAL);
      CREATE TABLE kinds (day DATETIME, name TEXT, big REAL, small REAL);
      CREATE TABLE tenths (v REAL);
    `);
    const wave = db.prepare("INSERT INTO waves VALUES (?, ?, ?)");
    for (let i = 0; i < 60; i++) {
      wave.run(sqlTime(now - 5 * HOUR + i * 240_000), 10 + i, 200 - i);
    }
    for (const [table, first, second] of [
      ["nanos", 1.7e18, 1.7e18 + 256],
      ["noise", 0.3, 0.1 + 0.2],
    ] as const) {
      const row = db.prepare(`INSERT INTO ${table} VALUES (?, ?)`);
      row.run(sqlTime(now - 2 * HOUR), first);
      row.run(sqlTime(now - HOUR), second);
    }
    const kind = db.prepare("INSERT INTO kinds VALUES (?, ?, ?, ?)");
    kind.run("2026-03-01 10:00:00", "alpha", 1234.5, 0.0000001);
    kind.run("2026-04-02 11:30:00", "beta", 2.5, 0.25);
    kind.run("2027-05-03 12:45:00", "gamma", 1_000_000, 3);
    const tenth = db.prepare("INSERT INTO tenths VALUES (?)");
    for (const v of [0.1, 0.2, 0.3, 0.3, 0.4, 0.5, 0.6, 0.6, 0.6, 0.7]) tenth.run(v);
  } finally {
    db.close();
  }
  const owner = await Api.owner();
  try {
    sourceId = await owner.createSqliteSource(unique("Drawing"), file);
  } finally {
    await owner.dispose();
  }
});

interface PanelSpec {
  title: string;
  type: string;
  sql?: string;
  options?: Record<string, unknown>;
  w?: number;
  h?: number;
  target?: { datasourceId: string; query: Record<string, unknown> };
}

async function dashboard(panels: PanelSpec[]): Promise<string> {
  const owner = await Api.owner();
  try {
    return await owner.createDashboard({
      schemaVersion: 2,
      title: unique("Drawing"),
      timeRange: { from: "now-6h", to: "now" },
      variables: [],
      panels: panels.map(({ title, type, sql, options = {}, w = 12, h = 8, target }, i) => ({
        id: title,
        title,
        type,
        options,
        grid: { x: (i % 2) * 12, y: Math.floor(i / 2) * 8, w, h },
        targets: [{ refId: "A", ...(target ?? { datasourceId: sourceId, query: { sql } }) }],
      })),
    });
  } finally {
    await owner.dispose();
  }
}

const card = (page: Page, title: string) => page.getByRole("article", { name: title, exact: true });
const plot = (page: Page, title: string) => page.getByRole("group", { name: title, exact: true });

/** Texts of a drawing that stand outside of it, with by how many px. */
const cut = (texts: Locator) =>
  texts.evaluateAll((all) =>
    all.flatMap((el) => {
      const svg = (el as SVGElement).ownerSVGElement?.getBoundingClientRect();
      const box = el.getBoundingClientRect();
      if (svg === undefined || box.width === 0) return [];
      const by = Math.max(svg.left - box.left, box.right - svg.right);
      return by > 1 ? [`"${el.textContent}" by ${Math.round(by)} px`] : [];
    }),
  );

test("a time series over falling times reads out like the rising one (PANELS-5)", async ({
  page,
}) => {
  const options = { legend: { mode: "table", placement: "bottom", values: ["last"] } };
  const id = await dashboard(
    ["ASC", "DESC"].map((order) => ({
      title: order,
      type: "timeseries",
      options,
      sql: `SELECT ts AS time, a FROM waves ORDER BY ts ${order}`,
    })),
  );
  await signInOwner(page);
  await page.goto(`/dashboards/${id}`);
  const read: Record<string, string[]> = {};
  for (const order of ["ASC", "DESC"]) {
    const chart = plot(page, order);
    await expect(chart.locator("canvas").first()).toBeVisible();
    const last = card(page, order).locator(".viz-legend__table tbody td").first();
    const found = [((await last.textContent()) ?? "").trim()];
    await chart.focus();
    for (const key of ["Home", "End"]) {
      await page.keyboard.press(key);
      await expect(chart.getByRole("status")).toContainText(/a: \d/);
      found.push(/a: (\S+)/.exec((await chart.getByRole("status").textContent()) ?? "")?.[1] ?? "");
    }
    await page.keyboard.press("Escape");
    read[order] = found;
  }
  expect(read.ASC?.slice(1)).toEqual(["10", "69"]);
  expect(read.DESC).toEqual(read.ASC);
});

for (const lang of ["en", "de"] as const) {
  test(`a column filter finds the text the cell shows, ${lang} (PANELS-6)`, async ({ pageAs }) => {
    const id = await dashboard([
      {
        title: "Kinds",
        type: "table",
        options: { columnFilters: true },
        sql: "SELECT day, name, big FROM kinds ORDER BY day",
      },
    ]);
    const who = lang === "de" ? OWNER_DE : OWNER;
    const page = await pageAs(who.email, who.password, {
      locale: lang === "de" ? "de-DE" : "en-US",
      viewport: { width: 1600, height: 1000 },
    });
    await page.goto(`/dashboards/${id}`);
    const rows = page.locator("tbody tr.vt__row");
    await expect(rows).toHaveCount(3);
    const cells = await rows.first().locator("td").allTextContents();
    for (const [column, index] of [
      ["day", 0],
      ["big", 2],
    ] as const) {
      const filter = page.getByLabel(t("panels.table.filterColumn", { column }, lang), {
        exact: true,
      });
      await filter.fill((cells[index] ?? "").trim());
      await expect(rows, cells[index]).toHaveCount(1);
      await expect(rows).toContainText("alpha");
      await filter.fill("");
      await expect(rows).toHaveCount(3);
    }
  });
}

test("a histogram counts each value in its bucket, on whole lines (PANELS-7, 20, 25)", async ({
  page,
}) => {
  const id = await dashboard([
    {
      title: "tenths",
      type: "histogram",
      options: { bucketSize: 0.1 },
      sql: "SELECT v FROM tenths",
    },
    { title: "two", type: "histogram", sql: "SELECT 5.0 AS v UNION ALL SELECT 9.0" },
    { title: "wide", type: "histogram", sql: "SELECT a * 100000 AS a FROM waves" },
  ]);
  await signInOwner(page);
  await page.goto(`/dashboards/${id}`);
  const chart = plot(page, "tenths");
  await chart.focus();
  await page.keyboard.press("Home");
  const counts: number[] = [];
  for (let i = 0; i < 7; i++) {
    const status = (await chart.getByRole("status").textContent()) ?? "";
    counts.push(Number(/(\d+)\s*$/.exec(status)?.[1]));
    await page.keyboard.press("ArrowRight");
  }
  expect(counts).toEqual([1, 1, 2, 1, 1, 3, 1]);
  for (const title of ["tenths", "two", "wide"]) {
    const labels = card(page, title).locator('text.ts__label[text-anchor="end"]');
    await expect(labels.first()).toBeVisible();
    const lines = (await labels.allTextContents()).map(Number);
    const steps = lines.slice(1).map((n, i) => n - (lines[i] as number));
    expect(steps.length, title).toBeGreaterThan(0);
    expect(new Set(steps).size, `${title}: ${lines.join(", ")}`).toBe(1);
    expect(steps[0], title).toBeGreaterThanOrEqual(1);
    expect(await cut(card(page, title).locator("svg.bar__svg text")), title).toEqual([]);
  }
});

for (const [name, type, sql] of [
  ["large numbers in a time series", "timeseries", "SELECT ts AS time, v FROM nanos ORDER BY ts"],
  ["0.3 and 0.1 + 0.2", "timeseries", "SELECT ts AS time, v FROM noise ORDER BY ts"],
  ["large numbers in an XY chart", "xy", "SELECT rowid AS n, v FROM nanos"],
] as const) {
  test(`close values do not freeze the page: ${name} (PANELS-8)`, async ({ page }) => {
    const id = await dashboard([{ title: "close", type, sql }]);
    await signInOwner(page);
    await page.goto(`/dashboards/${id}`, { waitUntil: "commit" });
    const mark = type === "xy" ? ".xy__point" : "canvas";
    await expect(card(page, "close").locator(mark).first()).toBeVisible();
    await expect(card(page, "close").locator("[role=alert]")).toHaveCount(0);
  });
}

test("a very small number is not shown as 0 (PANELS-9)", async ({ page }) => {
  const id = await dashboard([
    { title: "rows", type: "table", sql: "SELECT name, small FROM kinds ORDER BY name" },
    { title: "one", type: "stat", sql: "SELECT 0.0000001 AS small" },
  ]);
  await signInOwner(page);
  await page.goto(`/dashboards/${id}`);
  const row = card(page, "rows").locator("tbody tr").filter({ hasText: "alpha" });
  await expect(row.locator("td").nth(1)).toHaveText("0.0000001");
  await expect(card(page, "one").locator(".stat__value").first()).toHaveText("0.0000001");
});

test("names and long numbers stand whole in their drawing (PANELS-21, 22, 25)", async ({
  page,
}) => {
  const id = await dashboard([
    {
      title: "heat",
      type: "heatmap",
      sql: "SELECT ts AS time, b * -1000 AS b FROM waves",
    },
    {
      title: "history",
      type: "status-history",
      sql: "SELECT ts AS time, a FROM waves ORDER BY ts",
    },
    {
      title: "gauges",
      type: "gauge",
      w: 8,
      h: 7,
      sql: "SELECT 1234567890 AS a, 21474836480 AS b, 42 AS c",
    },
  ]);
  await signInOwner(page);
  await page.goto(`/dashboards/${id}`);
  const rows = card(page, "heat").locator('text.ts__label[text-anchor="end"]');
  await expect(rows.first()).toContainText("-200,000");
  await expect.poll(() => cut(rows)).toEqual([]);
  const times = card(page, "history").locator(".state__axis-svg text");
  await expect(times.first()).toBeVisible();
  const beyond = await times.evaluateAll((all) =>
    all.flatMap((el) => {
      const svg = (el as SVGElement).ownerSVGElement?.getBoundingClientRect();
      return svg !== undefined && el.getBoundingClientRect().right > svg.right + 1
        ? [el.textContent]
        : [];
    }),
  );
  expect(beyond).toEqual([]);

  const values = card(page, "gauges").locator(".gauge__text:not(.visually-hidden)");
  await expect(values).toHaveText(["1,234,567,890", "21,474,836,480", "42"]);
  // Inside the ring: clear of the arc's inner edge (radius 69 of 192 units across) on both sides.
  await expect
    .poll(() =>
      values.evaluateAll((all) =>
        all.flatMap((el) => {
          const svg = (el as SVGElement).ownerSVGElement as SVGSVGElement;
          const unit = svg.getScreenCTM()?.a ?? 1;
          const width = el.getBoundingClientRect().width / unit;
          return width > 2 * 69 ? [`${el.textContent}: ${Math.round(width)}`] : [];
        }),
      ),
    )
    .toEqual([]);
});

test("an XY chart draws the points at its edges whole (PANELS-24)", async ({ page }) => {
  const id = await dashboard([
    { title: "one", type: "xy", sql: "SELECT a, b FROM waves WHERE a < 11" },
    { title: "all", type: "xy", sql: "SELECT a, b FROM waves" },
  ]);
  await signInOwner(page);
  await page.goto(`/dashboards/${id}`);
  for (const title of ["one", "all"]) {
    const points = card(page, title).locator(".xy__point");
    await expect(points.first()).toBeVisible();
    const halves = await points.evaluateAll(
      (all) =>
        all.filter((point) => {
          // Cut by a clip path around it, or by the drawing's own edge.
          const svg = (point as SVGElement).ownerSVGElement as SVGSVGElement;
          const box = point.getBoundingClientRect();
          const room = (
            point.closest("[clip-path]") === null ? svg : svg.querySelector("clipPath rect")
          ) as SVGElement;
          const edge = room.getBoundingClientRect();
          return (
            box.left < edge.left - 0.5 ||
            box.top < edge.top - 0.5 ||
            box.right > edge.right + 0.5 ||
            box.bottom > edge.bottom + 0.5
          );
        }).length,
    );
    if (title === "one") await expect(points).toHaveCount(1);
    expect(halves, title).toBe(0);
  }
});

test("a pie over negative numbers says what it needs (PANELS-26)", async ({ page }) => {
  const id = await dashboard([
    { title: "pie", type: "piechart", sql: "SELECT name, big * -1 AS loss FROM kinds" },
  ]);
  await signInOwner(page);
  await page.goto(`/dashboards/${id}`);
  await expect(card(page, "pie")).toContainText(t("dashboards.panels.empty.noPositive"));
});

test("a narrow trace panel keeps room for its bars (CRAWL-9)", async ({ page }) => {
  const owner = await Api.owner();
  const tempo = await owner.createSource(unique("Tempo"), "tempo", {
    url: "http://127.0.0.1:3200",
  });
  await owner.dispose();
  // No Tempo runs beside the tests: its answer is given here.
  await page.route(/\/api\/orgs\/[^/]+\/dashboards\/[^/]+\/panels\/trace\/query$/, (route) =>
    route.fulfill({
      json: { results: { A: { result: { shape: "trace", trace: checkoutTrace() } } } },
    }),
  );
  const id = await dashboard([
    {
      title: "trace",
      type: "trace",
      w: 6,
      h: 10,
      target: { datasourceId: tempo, query: { traceId: TRACE_ID } },
    },
  ]);
  await signInOwner(page);
  await page.goto(`/dashboards/${id}`);
  const grid = card(page, "trace").getByRole("treegrid");
  await expect(grid.getByRole("row").nth(3)).toBeVisible();
  const room = await grid.evaluate((el) => {
    const lane = el.querySelector(".trace-row__lane")?.getBoundingClientRect().width ?? 0;
    const ticks = [...el.querySelectorAll(".trace-axis__tick")]
      .map((tick) => tick.getBoundingClientRect())
      .filter((box) => box.width > 0)
      .sort((a, b) => a.left - b.left);
    return {
      width: el.clientWidth,
      lane,
      over: ticks.some((box, i) => box.right > (ticks[i + 1]?.left ?? Number.POSITIVE_INFINITY)),
      sideways: el.scrollWidth - el.clientWidth,
      // The word "Error" ends inside its cell, with some of the service's name before it.
      flags: [...el.querySelectorAll(".trace-row__flag")].map((flag) => {
        const cell = flag.parentElement?.getBoundingClientRect().right ?? 0;
        const service = flag.parentElement?.querySelector(".trace-row__service");
        return {
          cut: Math.max(0, flag.getBoundingClientRect().right - cell),
          service: service?.getBoundingClientRect().width ?? 0,
        };
      }),
      head:
        (el.querySelector(".trace-grid__label")?.getBoundingClientRect().height ?? 0) /
        (el.querySelector(".trace-grid__head")?.getBoundingClientRect().height ?? 1),
    };
  });
  expect(room.lane / room.width, JSON.stringify(room)).toBeGreaterThan(0.2);
  expect(room.over, JSON.stringify(room)).toBe(false);
  expect(room.sideways, JSON.stringify(room)).toBeLessThanOrEqual(0);
  expect(room.flags.length).toBeGreaterThan(0);
  for (const flag of room.flags) {
    expect(flag.cut, JSON.stringify(room)).toBeLessThan(1);
    expect(flag.service, JSON.stringify(room)).toBeGreaterThan(24);
  }
  expect(room.head, JSON.stringify(room)).toBeLessThan(1);
});
