import { Api } from "./support/api";
import { REGIONS } from "./support/fixture-db";
import { expect, signInOwner, test } from "./support/test";

/**
 * A bar chart with several queries draws the bars of every visible query, not only one of them,
 * and a free colour (`#rrggbb`) set through an override reaches the marks of the bar chart, the
 * pie chart and the stat, not only the time series. With several queries every bar carries its
 * value, the queries can stack, and an override for a category's name colours its pie slice.
 * A value mapping's custom colour reaches a table's cells, and a pie chart draws its slices in
 * its own order.
 */
let dashboardId = "";

const FREE = "#2a9d8f";
const FREE_RGB = "rgb(42, 157, 143)";

test.beforeAll(async ({ world }) => {
  const owner = await Api.owner();
  const target = (refId: string, sql: string, hide = false) => ({
    refId,
    datasourceId: world.sourceId,
    query: { sql },
    ...(hide ? { hide: true } : {}),
  });
  // All rows, not a time range: the four regions are there whenever the test runs.
  const perRegion = (value: string) =>
    `SELECT region, ${value} FROM sales GROUP BY region ORDER BY region`;
  const override = (name: string) => ({
    defaults: {},
    overrides: [{ matcher: { type: "name", value: name }, properties: { color: FREE } }],
  });
  const totals = "SELECT ROUND(SUM(amount)) AS total, COUNT(*) AS orders FROM sales";
  dashboardId = await owner.createDashboard({
    schemaVersion: 1,
    title: "Queries and colours",
    timeRange: { from: "now-6h", to: "now" },
    variables: [],
    panels: [
      {
        id: "queries",
        type: "bar",
        title: "Three queries",
        grid: { x: 0, y: 0, w: 12, h: 8 },
        targets: [
          target("A", perRegion("ROUND(SUM(amount)) AS total")),
          target("B", perRegion("ROUND(MAX(amount) * 50) AS largest")),
          target("C", perRegion("COUNT(*) AS orders")),
          // A hidden query stays out of the drawing.
          target("D", perRegion("ROUND(MIN(amount)) AS smallest"), true),
        ],
        options: { showValues: true, legend: { mode: "list", placement: "bottom", values: [] } },
      },
      {
        id: "bar-free",
        type: "bar",
        title: "Bars in a free colour",
        grid: { x: 12, y: 0, w: 12, h: 8 },
        targets: [target("A", perRegion("ROUND(SUM(amount)) AS total"))],
        options: {},
        fieldConfig: override("total"),
      },
      {
        id: "pie-free",
        type: "piechart",
        title: "Pie in a free colour",
        grid: { x: 0, y: 8, w: 12, h: 8 },
        targets: [target("A", totals)],
        options: { labels: "none" },
        fieldConfig: override("total"),
      },
      {
        id: "stat-free",
        type: "stat",
        title: "Stat in a free colour",
        grid: { x: 12, y: 8, w: 12, h: 8 },
        targets: [target("A", "SELECT ROUND(SUM(amount)) AS total FROM sales")],
        options: { colorMode: "value" },
        fieldConfig: override("total"),
      },
      {
        id: "stacked",
        type: "bar",
        title: "Stacked queries",
        grid: { x: 0, y: 16, w: 12, h: 8 },
        targets: [
          target("A", perRegion("ROUND(SUM(amount)) AS total")),
          target("B", perRegion("ROUND(MAX(amount) * 50) AS largest")),
        ],
        options: { stacking: "normal" },
      },
      {
        id: "pie-slice",
        type: "piechart",
        title: "Pie with one region in a free colour",
        grid: { x: 12, y: 16, w: 12, h: 8 },
        targets: [target("A", perRegion("ROUND(SUM(amount)) AS total"))],
        options: { labels: "none" },
        fieldConfig: override("Ost"),
      },
      {
        id: "pie-order",
        type: "piechart",
        title: "Pie in its own slice order",
        grid: { x: 0, y: 24, w: 12, h: 8 },
        targets: [target("A", perRegion("ROUND(SUM(amount)) AS total"))],
        options: {
          labels: "none",
          legend: { mode: "list", placement: "bottom", values: [] },
          legendValues: [],
          sliceOrder: "manual",
          sliceNames: ["West", "Nord"],
        },
      },
      {
        id: "table-hex",
        type: "table",
        title: "Table cells in a custom colour",
        grid: { x: 12, y: 24, w: 12, h: 8 },
        targets: [target("A", perRegion("ROUND(SUM(amount)) AS total"))],
        options: {},
        fieldConfig: {
          defaults: {},
          overrides: [
            {
              matcher: { type: "name", value: "total" },
              properties: {
                cellDisplay: "color-background",
                mappings: [{ type: "range", from: null, to: null, color: FREE }],
              },
            },
          ],
        },
      },
    ],
  });
  await owner.dispose();
});

test.use({ viewport: { width: 1440, height: 900 } });

test("a bar chart shows the bars of all its visible queries", async ({ page }) => {
  await signInOwner(page);
  await page.goto(`/dashboards/${dashboardId}`);
  const card = page.locator('[data-panel-id="queries"]');
  // Four regions, three visible queries: three bars per region.
  await expect(card.locator(".bar__rect")).toHaveCount(REGIONS.length * 3);
  await expect(card.locator(".ts__legend-item")).toHaveText(["total", "largest", "orders"]);
  // Each query keeps its own palette colour.
  const fills = await card
    .locator(".bar__rect")
    .evaluateAll((rects) => rects.map((rect) => getComputedStyle(rect).fill));
  expect(new Set(fills).size).toBe(3);
  // Every bar of every query carries its value.
  await expect(card.locator(".bar__value")).toHaveCount(REGIONS.length * 3);
  await expect(card.locator(".panel-note")).toHaveCount(0);
});

test("stacked bars put the queries of a region on each other", async ({ page }) => {
  await signInOwner(page);
  await page.goto(`/dashboards/${dashboardId}`);
  const bars = page.locator('[data-panel-id="stacked"] .bar__rect');
  await expect(bars).toHaveCount(REGIONS.length * 2);
  const xs = await bars.evaluateAll((rects) => rects.map((rect) => rect.getAttribute("x")));
  // One column per region: both queries' parts stand at the same place.
  expect(new Set(xs).size).toBe(REGIONS.length);
});

test("an override for a region's name colours its pie slice", async ({ page }) => {
  await signInOwner(page);
  await page.goto(`/dashboards/${dashboardId}`);
  const slices = page.locator('[data-panel-id="pie-slice"] .pie__slice');
  await expect(slices).toHaveCount(REGIONS.length);
  const fills = await slices.evaluateAll((paths) =>
    paths.map((path) => getComputedStyle(path).fill),
  );
  expect(fills.map((fill) => fill === FREE_RGB)).toEqual(REGIONS.map((r) => r === "Ost"));
});

test("a free colour from an override reaches bar, pie and stat", async ({ page }) => {
  await signInOwner(page);
  await page.goto(`/dashboards/${dashboardId}`);
  const bars = page.locator('[data-panel-id="bar-free"] .bar__rect');
  await expect(bars).toHaveCount(4);
  for (const fill of await bars.evaluateAll((rects) =>
    rects.map((rect) => getComputedStyle(rect).fill),
  )) {
    expect(fill).toBe(FREE_RGB);
  }

  // The pie: the slice of the overridden field in the free colour, the other in the palette.
  const slices = page.locator('[data-panel-id="pie-free"] .pie__slice');
  await expect(slices).toHaveCount(2);
  const sliceFills = await slices.evaluateAll((paths) =>
    paths.map((path) => getComputedStyle(path).fill),
  );
  expect(sliceFills[0]).toBe(FREE_RGB);
  expect(sliceFills[1]).not.toBe(FREE_RGB);

  const value = page.locator('[data-panel-id="stat-free"] .stat__value');
  await expect(value).toBeVisible();
  await expect(value).toHaveCSS("color", FREE_RGB);
});

test("a pie chart draws its slices in its own order", async ({ page }) => {
  await signInOwner(page);
  await page.goto(`/dashboards/${dashboardId}`);
  const card = page.locator('[data-panel-id="pie-order"]');
  await expect(card.locator(".pie__slice")).toHaveCount(REGIONS.length);
  // The listed names first, the others after them in data order.
  await expect(card.locator(".ts__legend-item")).toHaveText(["West", "Nord", "Ost", "Süd"]);
});

test("a value mapping's custom colour fills a table's cells", async ({ page }) => {
  await signInOwner(page);
  await page.goto(`/dashboards/${dashboardId}`);
  const cells = page.locator('[data-panel-id="table-hex"] .vt__cell--fill');
  await expect(cells).toHaveCount(REGIONS.length);
  for (const background of await cells.evaluateAll((tds) =>
    tds.map((td) => getComputedStyle(td).backgroundColor),
  )) {
    // The tint of the colour: the colour itself, translucent over the surface.
    expect(background).toMatch(/^rgba\(42, 157, 143, 0\.\d+\)$/);
  }
});
