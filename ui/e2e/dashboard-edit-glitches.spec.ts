import type { Locator, Page } from "@playwright/test";
import type { GraphSet, QueryResponse } from "../src/api/generated/shapes";
import { Api, unique } from "./support/api";
import { fulfillStream } from "./support/graphStream";
import { t } from "./support/i18n";
import { judge, measureLayout, type Rule, type Violation } from "./support/layout-rules";
import { expect, signInOwner, test, type World } from "./support/test";

/*
 * Glitches of a dashboard in edit mode (issues #635, #636, #637): a panel moved or resized shows
 * only its stand-in until the release and is drawn once at its new size; the folded minimap's
 * button sits where the open minimap's corner is; and with a graph panel selected, the
 * inspector's sheet docks beside the panels (owner decision 15 Dec: no panel under it, the grid
 * takes the width left), the graph's style sheet starts below the graph's toolbar and no panel
 * reaches past the window's edge.
 *
 * The e2e services have no graph database here, so the graph panel's stored query is answered
 * with a recorded graph (as in graph-tigergraph.spec.ts); the table reads the SQL fixture.
 */

const STEP_MS = 15_000;

/** Chromium's software WebGL notes a stall while Sigma reads pixels back: not an error. */
const SIGMA_WEBGL_NOTICE =
  /^warning: \[\.WebGL-0x[0-9a-f]+\]GL Driver Message \(OpenGL, Performance, GL_CLOSE_PATH_NV, High\): GPU stall due to ReadPixels/;

test.beforeEach(({ consoleGuard }) => {
  consoleGuard.allow(SIGMA_WEBGL_NOTICE);
});

const GRAPH = "Referral network";
const TABLE = "Top referrers";
const SERIES = "Sales";

/** Twelve customers, each referred by the one before. */
const REFERRALS: GraphSet = {
  nodes: Array.from({ length: 12 }, (_, i) => ({
    id: `c${i}`,
    labels: ["Customer"],
    properties: { name: `Customer ${i + 1}`, plan: i % 3 === 0 ? "pro" : "basic" },
  })),
  edges: Array.from({ length: 11 }, (_, i) => ({
    id: `r${i}`,
    type: "REFERRED",
    from: `c${i}`,
    to: `c${i + 1}`,
    properties: {},
  })),
  schema: { labels: ["Customer"], edgeTypes: ["REFERRED"], propertyKeys: {} },
} as unknown as GraphSet;

function graphAnswer(refId: string, graph: GraphSet): QueryResponse {
  return { results: { [refId]: { result: { shape: "graph", graph } } } };
}

/** Answers the graph panel's stored query (a stream) and any free graph query with the graph. */
async function recordGraph(page: Page): Promise<void> {
  await page.route(
    /\/api\/orgs\/[^/]+\/dashboards\/[^/]+\/panels\/graph\/query\/stream(\?.*)?$/,
    (route) => fulfillStream(route, graphAnswer("A", REFERRALS)),
  );
}

/** The graph panel left, the table right (beside the inspector's sheet), a series below. */
async function seedDashboard(world: World, graphHeight: number): Promise<string> {
  const owner = await Api.owner();
  try {
    // Never reached: the graph's answers are recorded above.
    const graphSource = await owner.createSource(
      unique("Referrals (recorded)"),
      "tigergraph",
      { url: "http://127.0.0.1:9", graph: "referrals", user: "reader" },
      { password: "recorded" },
    );
    return await owner.createDashboard({
      schemaVersion: 1,
      title: unique("Who refers whom"),
      timeRange: { from: "now-6h", to: "now" },
      panels: [
        {
          id: "graph",
          type: "network",
          title: GRAPH,
          grid: { x: 0, y: 0, w: 14, h: graphHeight },
          targets: [
            {
              refId: "A",
              datasourceId: graphSource,
              query: { gsql: "INTERPRET QUERY () FOR GRAPH referrals { PRINT 1; }" },
            },
          ],
        },
        {
          id: "table",
          type: "table",
          title: TABLE,
          grid: { x: 14, y: 0, w: 10, h: 12 },
          targets: [
            {
              refId: "A",
              datasourceId: world.sourceId,
              query: { sql: "SELECT region, amount, ts FROM sales ORDER BY ts" },
            },
          ],
        },
        {
          id: "series",
          type: "timeseries",
          title: SERIES,
          grid: { x: 0, y: 12, w: 12, h: 8 },
          targets: [
            {
              refId: "A",
              datasourceId: world.sourceId,
              query: {
                sql: "SELECT ts AS time, amount FROM sales WHERE region = 'Nord' AND $__timeFilter(ts) ORDER BY ts",
              },
            },
          ],
        },
      ],
    });
  } finally {
    await owner.dispose();
  }
}

const card = (page: Page, id: string): Locator => page.locator(`[data-panel-id="${id}"]`);

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** A box rounded to whole pixels, once the element holds still (glides done, two frames). */
function boxOf(locator: Locator): Promise<Box> {
  return locator.evaluate(async (element) => {
    await Promise.all(
      element.getAnimations().map((animation) => animation.finished.catch(() => undefined)),
    );
    await new Promise<void>((done) =>
      requestAnimationFrame(() => requestAnimationFrame(() => done())),
    );
    const box = element.getBoundingClientRect();
    return {
      x: Math.round(box.x),
      y: Math.round(box.y),
      width: Math.round(box.width),
      height: Math.round(box.height),
    };
  });
}

/** The layout relation rules of issue #637 (support/layout-rules.ts). */
const RELATIONS: readonly Rule[] = ["sheet-under-sticky", "panel-cut-off", "pane-top-hidden"];

/**
 * What the relation rules find on the page as it is now (after two frames). The sheet, the
 * panels and the style sheet have to be measured, so a missing mark fails instead of passing.
 */
async function relations(page: Page): Promise<Violation[]> {
  await page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
  );
  const measured = await page.evaluate(measureLayout);
  const kinds = new Set(measured.map((one) => one.kind));
  for (const kind of ["sheet", "panel", "pane"] as const) {
    expect(kinds.has(kind), `a "${kind}" mark measured`).toBe(true);
  }
  return judge(measured).filter((found) => RELATIONS.includes(found.rule));
}

/**
 * The sheet docked beside the panels (owner decision 15 Dec): every panel's right edge left of
 * the sheet, and the panels' grid as wide as the canvas less the sheet's column and the gap.
 */
async function expectDocked(page: Page, panels: readonly string[]): Promise<void> {
  const sheet = await boxOf(page.locator(".dash-sheet"));
  for (const id of panels) {
    const box = await boxOf(card(page, id));
    expect(box.x + box.width, `${id}: right edge left of the sheet`).toBeLessThanOrEqual(sheet.x);
  }
  const widths = await page.locator(".dash-canvas").evaluate((canvas) => {
    const gap = Number.parseFloat(getComputedStyle(canvas).columnGap) || 0;
    const grid = canvas.querySelector(".dash-grid")?.getBoundingClientRect().width ?? 0;
    const column = canvas.querySelector(".dash-sheet")?.getBoundingClientRect().width ?? 0;
    return { canvas: canvas.clientWidth, grid, rest: canvas.clientWidth - column - gap };
  });
  expect(
    Math.abs(widths.grid - widths.rest),
    `grid ${widths.grid} px of ${widths.rest} px`,
  ).toBeLessThanOrEqual(1);
}

function overlaps(a: Box, b: Box): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

async function middleOf(locator: Locator) {
  const box = await locator.boundingBox();
  if (box === null) throw new Error("not visible");
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** One grid column and one grid row in px. */
async function cellOf(page: Page) {
  return page.locator(".dash-grid").evaluate((grid) => {
    const style = getComputedStyle(grid);
    const gap = Number.parseFloat(style.columnGap) || 0;
    return {
      width: (grid.clientWidth + gap) / 24,
      height: Number.parseFloat(style.gridAutoRows) + (Number.parseFloat(style.rowGap) || 0),
    };
  });
}

async function openEditing(page: Page, world: World, graphHeight = 12): Promise<void> {
  await recordGraph(page);
  const id = await seedDashboard(world, graphHeight);
  await signInOwner(page, "en");
  await page.goto(`/dashboards/${id}?edit=true`, { timeout: STEP_MS });
  for (const panel of ["graph", "table", "series"]) {
    await expect(card(page, panel)).toBeVisible({ timeout: STEP_MS });
  }
  await expect(card(page, "table").getByRole("table")).toBeVisible({ timeout: STEP_MS });
}

/**
 * Selects a panel and waits for the inspector's sheet: docked, it narrows the grid, so the drag
 * tests measure with it already open (a drag selects the panel it drops).
 */
async function selectPanel(page: Page, id: string): Promise<void> {
  await card(page, id).locator(".panel-card__title").click();
  await expect(card(page, id)).toHaveAttribute("aria-current", "true");
  await expect(page.locator(".dash-sheet")).toBeVisible();
}

/** The graph's drawing, or a skip where the browser cannot draw graphs. */
async function drawing(page: Page): Promise<Locator> {
  const graph = card(page, "graph");
  const stage = graph.getByRole("application", { name: GRAPH, exact: true });
  const noWebgl = graph.getByText(t("graph.notice.noWebgl"), { exact: true });
  await expect(stage.or(noWebgl)).toBeVisible({ timeout: STEP_MS });
  test.skip(await noWebgl.isVisible(), "this browser cannot draw graphs");
  return stage;
}

test.describe("a moved or resized panel shows only its stand-in until the release", () => {
  test.use({ viewport: { width: 1600, height: 1000 } });

  test("resizing: the placeholder stretches, the panel is out of sight, and is drawn at the new size after the release", async ({
    page,
    world,
  }) => {
    await openEditing(page, world);
    await selectPanel(page, "series");
    const cell = await cellOf(page);
    const series = card(page, "series");
    const before = await boxOf(series);
    const from = await middleOf(series.locator(".panel-card__resize"));
    // Focus inside the card when the drag begins: hiding the card must not lose it for good.
    const handle = series.locator(".panel-card__handle");
    await handle.focus();

    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + cell.width * 2, from.y + cell.height, { steps: 5 });
    await page.mouse.move(from.x + cell.width * 4, from.y + cell.height * 2, { steps: 5 });
    // During the drag: no panel drawn at its old size inside a larger frame, only the stand-in.
    const placeholder = page.locator(".dash-placeholder");
    await expect(placeholder).toBeVisible();
    await expect(placeholder).toHaveText(SERIES);
    await expect(series).toBeHidden();
    await expect
      .poll(async () => (await boxOf(placeholder)).width)
      .toBeGreaterThan(before.width + cell.width * 3);
    const previewed = await boxOf(placeholder);
    await page.mouse.up();

    // After the release: the panel stands where the stand-in stood, with its content.
    await expect(placeholder).toHaveCount(0);
    await expect(series).toBeVisible();
    await expect(series.locator(".panel-card__body")).toBeVisible();
    await expect.poll(() => boxOf(series)).toEqual(previewed);
    // The chart inside follows the new width (drawn at the final size).
    await expect
      .poll(async () => (await boxOf(series.locator(".panel-card__body"))).width)
      .toBeGreaterThan(before.width + cell.width * 3);
    // The focus came back to where it was.
    await expect(handle).toBeFocused();
  });

  for (const mode of ["resize", "move"] as const) {
    test(`Escape during a pointer ${mode}: the panel is back where it was, whole, and the stand-in is gone`, async ({
      page,
      world,
    }) => {
      await openEditing(page, world);
      await selectPanel(page, "series");
      const cell = await cellOf(page);
      const series = card(page, "series");
      const before = await boxOf(series);
      const from = await middleOf(
        series.locator(mode === "resize" ? ".panel-card__resize" : ".panel-card__handle"),
      );

      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      await page.mouse.move(from.x + cell.width * 2, from.y + cell.height, { steps: 5 });
      await page.mouse.move(from.x + cell.width * 4, from.y + cell.height * 2, { steps: 5 });
      await expect(page.locator(".dash-placeholder")).toBeVisible();
      await page.keyboard.press("Escape");

      await expect(page.locator(".dash-placeholder")).toHaveCount(0);
      await expect(series).toBeVisible();
      await expect(series.locator(".panel-card__body")).toBeVisible();
      await expect.poll(() => boxOf(series)).toEqual(before);
      await page.mouse.up();
      await expect.poll(() => boxOf(series)).toEqual(before);
      // Still in edit mode: Escape ended only the drag.
      await expect(series.locator(".panel-card__resize")).toBeVisible();
    });
  }

  test("moving: the panel keeps its header but not its content until the drop", async ({
    page,
    world,
  }) => {
    await openEditing(page, world);
    await selectPanel(page, "series");
    const cell = await cellOf(page);
    const series = card(page, "series");
    const before = await boxOf(series);
    const from = await middleOf(series.locator(".panel-card__handle"));

    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + cell.width * 3, from.y, { steps: 5 });
    await page.mouse.move(from.x + cell.width * 6, from.y, { steps: 5 });
    await expect(page.locator(".dash-placeholder")).toBeVisible();
    await expect(series.locator(".panel-card__header")).toBeVisible();
    await expect(series.locator(".panel-card__body")).toBeHidden();
    await page.mouse.up();

    await expect(page.locator(".dash-placeholder")).toHaveCount(0);
    await expect(series.locator(".panel-card__body")).toBeVisible();
    await expect
      .poll(async () => (await boxOf(series)).x)
      .toBeGreaterThan(before.x + cell.width * 5);
  });

  test("resizing by keyboard gives the same result: the new size, content shown", async ({
    page,
    world,
  }) => {
    await openEditing(page, world);
    await selectPanel(page, "series");
    const cell = await cellOf(page);
    const series = card(page, "series");
    const before = await boxOf(series);
    const handle = series.locator(".panel-card__handle");
    await handle.focus();
    await page.keyboard.press("Shift+ArrowRight");
    await page.keyboard.press("Shift+ArrowRight");
    await expect
      .poll(async () => (await boxOf(series)).width)
      .toBeGreaterThan(before.width + cell.width * 1.5);
    await expect(series.locator(".panel-card__body")).toBeVisible();
    await expect(page.locator(".dash-placeholder")).toHaveCount(0);
  });
});

/*
 * On a large screen the sheet of a selected panel shows its everyday parts at once: the types in
 * one line, the units beside the height, and the actions down to Delete without scrolling. The
 * move of its parts to the kit had made it a third taller.
 */
test("2560x1440: the sheet of a selected panel shows its types in one line and Delete without scrolling", async ({
  page,
  world,
}) => {
  await page.setViewportSize({ width: 2560, height: 1440 });
  await openEditing(page, world);
  await selectPanel(page, "series");
  const sheet = page.locator(".dash-sheet");
  const types = sheet.locator(".inspector__types button");
  await expect(types.first()).toBeVisible();
  const tops = await types.evaluateAll((buttons) =>
    buttons.map((button) => Math.round(button.getBoundingClientRect().top)),
  );
  expect(tops.length, "types to choose from").toBeGreaterThan(1);
  expect(new Set(tops).size, `lines of types: ${tops.join(", ")}`).toBe(1);
  const remove = sheet.getByRole("button", { name: t("dashboards.panel.remove"), exact: true });
  await expect(remove).toBeInViewport({ ratio: 1 });
});

for (const viewport of [
  { width: 1600, height: 1000 },
  { width: 375, height: 812 },
]) {
  test(`${viewport.width}x${viewport.height}: the folded minimap's button sits where the open minimap's corner is`, async ({
    page,
    world,
  }) => {
    await page.setViewportSize(viewport);
    await openEditing(page, world);
    const stage = await drawing(page);
    const graph = card(page, "graph");
    const minimap = graph.locator(".graph-minimap");
    const open = graph.locator(".graph-minimap__canvas");
    const show = graph.getByRole("button", { name: t("graphCanvas.minimap.show") });
    const hide = graph.getByRole("button", { name: t("graphCanvas.minimap.hide") });
    // Small panels start folded: open it first, to measure the open minimap's corner.
    await expect(show.or(hide)).toBeVisible();
    if (await show.isVisible()) await show.click();
    await expect(open).toBeVisible();
    const [stageBox, openBox] = await Promise.all([boxOf(stage), boxOf(open)]);
    await hide.click();
    await expect(show).toBeVisible();
    const folded = await boxOf(show);
    // Same inset from the drawing's right and bottom edge, within a pixel.
    const right = (b: Box) => stageBox.x + stageBox.width - (b.x + b.width);
    const bottom = (b: Box) => stageBox.y + stageBox.height - (b.y + b.height);
    expect(Math.abs(right(folded) - right(openBox)), "right inset").toBeLessThanOrEqual(1);
    expect(Math.abs(bottom(folded) - bottom(openBox)), "bottom inset").toBeLessThanOrEqual(1);
    await expect(minimap).toBeVisible();
    // Never under the resize grip or the legend.
    const resize = graph.locator(".panel-card__resize");
    if (await resize.isVisible()) {
      const grip = await boxOf(resize);
      expect(overlaps(folded, grip), "button under the resize grip").toBe(false);
      expect(overlaps(openBox, grip), "minimap under the resize grip").toBe(false);
    }
    const legend = graph.locator(".graph-legend");
    if (await legend.isVisible()) {
      expect(overlaps(folded, await boxOf(legend)), "button over the legend").toBe(false);
    }
  });
}

for (const [viewport, graphHeight] of [
  [{ width: 1024, height: 768 }, 12],
  [{ width: 1280, height: 900 }, 12],
  [{ width: 1920, height: 1080 }, 12],
  [{ width: 2560, height: 1440 }, 12],
  // A short graph panel: the style sheet used to be a window of a few lines there.
  [{ width: 1440, height: 900 }, 6],
] as const) {
  test(`${viewport.width}x${viewport.height}, graph panel ${graphHeight} rows high and selected: the sheet docks beside the panels, the style sheet starts below the toolbar, no panel leaves the window`, async ({
    page,
    world,
  }) => {
    await page.setViewportSize(viewport);
    await openEditing(page, world, graphHeight);
    const graph = card(page, "graph");
    await expect(
      graph.locator(".graph__stage").or(graph.getByText(t("graph.notice.noWebgl"))),
    ).toBeVisible({ timeout: STEP_MS });
    await graph.locator(".panel-card__title").click();
    await expect(graph).toHaveAttribute("aria-current", "true");
    const drawer = page.locator(".dash-inspector");
    await expect(drawer).toBeVisible();

    // Docked: the table's sticky heading and every other panel lie left of the sheet.
    await expectDocked(page, ["graph", "table", "series"]);

    // The style sheet of the graph: below the graph's toolbar, from its first line.
    await graph.getByRole("button", { name: /^Style/ }).click();
    const style = graph.getByRole("region", { name: t("graphStyle.sheet.label"), exact: true });
    await expect(style).toBeVisible();
    const toolbar = graph.locator(".graph__toolbar");
    const [bar, pane] = await Promise.all([boxOf(toolbar), boxOf(style)]);
    expect(pane.y, "style sheet below the toolbar").toBeGreaterThanOrEqual(bar.y + bar.height);
    const first = style.getByText(t("graphStyle.forGraphData"), { exact: true });
    const firstBox = await boxOf(first);
    // The sheet shows its opening lines whole, without scrolling the sheet itself.
    expect(firstBox.y, "the first line inside the sheet").toBeGreaterThanOrEqual(pane.y);
    expect(firstBox.y + firstBox.height, "the first line inside the sheet").toBeLessThanOrEqual(
      pane.y + pane.height,
    );
    expect(await style.evaluate((s) => s.scrollTop)).toBe(0);
    // The same relations as rules (support/layout-rules.ts): sheet over sticky parts, the pane's
    // top below the toolbar and in sight, every panel whole sideways.
    expect(await relations(page), "layout relation rules").toEqual([]);
    // Nothing inside the panel is scrolled away under its frame.
    for (const scrolled of await graph.evaluate((element) =>
      [element, ...element.querySelectorAll("*")]
        .filter((e) => e.scrollTop !== 0 || e.scrollLeft !== 0)
        .map((e) => `${e.tagName.toLowerCase()}.${e.className}`),
    )) {
      expect(scrolled, "scrolled inside the panel").toBe("");
    }
    // A short panel scrolls as a whole to the line, which then lies inside the panel's frame.
    await first.scrollIntoViewIfNeeded();
    const [shown, frame] = await Promise.all([boxOf(first), boxOf(graph)]);
    expect(shown.y, "the first line inside the panel").toBeGreaterThanOrEqual(frame.y);
    expect(shown.y + shown.height).toBeLessThanOrEqual(frame.y + frame.height);

    // Every panel within the window, the sheet still open, and no sideways scrolling.
    await expect(drawer).toBeVisible();
    for (const id of ["graph", "table", "series"]) {
      const box = await boxOf(card(page, id));
      expect(box.x, `${id} left edge`).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width, `${id} right edge`).toBeLessThanOrEqual(viewport.width);
    }
    const sideways = await page.evaluate(() =>
      [document.documentElement, ...document.querySelectorAll(".shell__main, .dash-canvas")]
        .filter((e) => e.scrollLeft !== 0 || e.scrollWidth > e.clientWidth + 1)
        .map((e) => e.className || e.tagName),
    );
    expect(sideways, "nothing scrolls sideways").toEqual([]);
  });
}

/**
 * Proof that the relation rules catch the glitches of #637: on the page above, each is brought
 * back the way it looked on 13 Dec, and the rule has to report it.
 */
test.describe("the layout relation rules catch the glitches of #637", () => {
  test.use({ viewport: { width: 1280, height: 900 } });

  test("the table's sticky heading over the sheet, the style sheet's top under the toolbar, a panel cut off at the left", async ({
    page,
    world,
  }) => {
    await openEditing(page, world, 6);
    const graph = card(page, "graph");
    await expect(
      graph.locator(".graph__stage").or(graph.getByText(t("graph.notice.noWebgl"))),
    ).toBeVisible({ timeout: STEP_MS });
    await graph.locator(".panel-card__title").click();
    await expect(page.locator(".dash-inspector")).toBeVisible();
    await graph.getByRole("button", { name: /^Style/ }).click();
    const style = graph.getByRole("region", { name: t("graphStyle.sheet.label"), exact: true });
    await expect(style).toBeVisible();
    expect(await relations(page)).toEqual([]);
    // The rules found, each once (the heading row and its cells are each sticky).
    const rules = async () => [...new Set((await relations(page)).map((found) => found.rule))];

    // The sheet floating over the panels as it did on 13 Dec (the panels moved half the sheet's
    // width under it, without a stacking context of their own), on the layer it had then (the
    // sticky column's), and the panels without a layer of their own: the table's heading row
    // is drawn over the sheet. Written through the CSSOM, which the page's CSP allows.
    const half = Math.round((await boxOf(page.locator(".dash-sheet"))).width / 2);
    await page.locator(".dash-canvas__main").evaluate((main: HTMLElement, by) => {
      main.style.position = "relative";
      main.style.left = `${by}px`;
    }, half);
    await page.locator(".dash-sheet").evaluate((sheet: HTMLElement) => {
      sheet.style.zIndex = "var(--z-sticky-column)";
    });
    await card(page, "table").evaluate((table: HTMLElement) => {
      table.style.isolation = "auto";
    });
    await expect.poll(rules).toEqual(["sheet-under-sticky"]);
    await page.locator(".dash-sheet").evaluate((sheet: HTMLElement) => {
      sheet.style.zIndex = "";
    });
    await card(page, "table").evaluate((table: HTMLElement) => {
      table.style.isolation = "";
    });
    // The sheet on its own layer again: on top even where panels reach under it.
    await expect.poll(rules).toEqual([]);
    await page.locator(".dash-canvas__main").evaluate((main: HTMLElement) => {
      main.style.position = "";
      main.style.left = "";
    });

    // The short panel scrolled so far that the style sheet starts above what it shows.
    const scroller = graph.locator(".graph");
    await scroller.evaluate((element) => {
      const sheet = element.querySelector(".graph-style-sheet");
      if (sheet === null) throw new Error("no style sheet");
      element.scrollTop +=
        sheet.getBoundingClientRect().top - element.getBoundingClientRect().top + 24;
    });
    await expect.poll(rules).toEqual(["pane-top-hidden"]);
    await scroller.evaluate((element) => {
      element.scrollTop = 0;
    });
    await expect.poll(rules).toEqual([]);

    // The canvas pushed left until the graph panel starts 40 px left of the window's edge, as
    // on 13 Dec: it is cut off at the left (and so is the panel below it, in the same column),
    // by the 40 px and the width of what lies left of the main area that clips it.
    const left = (await boxOf(graph)).x;
    await page.locator(".dash-canvas").evaluate((canvas: HTMLElement, by) => {
      canvas.style.translate = `${-by}px 0`;
    }, left + 40);
    const cut = await relations(page);
    expect(cut.length).toBeGreaterThan(0);
    for (const found of cut) {
      expect(found).toEqual(
        expect.objectContaining({
          rule: "panel-cut-off",
          detail: expect.stringMatching(/^cut off \d+ px at the left$/),
        }),
      );
      expect(Number(/\d+/.exec(found.detail)?.[0])).toBeGreaterThanOrEqual(40);
    }
  });
});

/** A dashboard of time series panels with notes beside their titles: description, time override. */
async function seedNoted(world: World, panels: { id: string; x: number; w: number }[]) {
  const owner = await Api.owner();
  try {
    return await owner.createDashboard({
      schemaVersion: 1,
      title: unique("Noted headers"),
      timeRange: { from: "now-6h", to: "now" },
      panels: panels.map((panel) => ({
        id: panel.id,
        type: "timeseries",
        title: SERIES,
        description: "Hourly sales of the northern region.",
        timeFrom: "now-1h",
        timeShift: "1d",
        grid: { x: panel.x, y: 0, w: panel.w, h: 8 },
        targets: [
          {
            refId: "A",
            datasourceId: world.sourceId,
            query: {
              sql: "SELECT ts AS time, amount FROM sales WHERE region = 'Nord' AND $__timeFilter(ts) ORDER BY ts",
            },
          },
        ],
      })),
    });
  } finally {
    await owner.dispose();
  }
}

/** The title shown whole and every visible header control inside the card. */
async function headerFits(panel: Locator): Promise<void> {
  const frame = await boxOf(panel);
  const title = panel.locator(".panel-card__title");
  await expect(title).toBeVisible();
  // "Sales" whole, not cut to an ellipsis (on 15 Dec it was 8 px wide, nothing readable).
  expect(
    await title.evaluate((element) => element.scrollWidth <= element.clientWidth + 1),
    "the title shown whole",
  ).toBe(true);
  const controls = panel.locator(".panel-card__header :is(button, a, [role='button'])");
  const count = await controls.count();
  expect(count).toBeGreaterThan(0);
  for (let i = 0; i < count; i += 1) {
    const control = controls.nth(i);
    if (!(await control.isVisible())) continue;
    const box = await boxOf(control);
    const name =
      (await control.getAttribute("aria-label")) ?? (await control.textContent()) ?? `#${i}`;
    expect(box.x, `${name}: left edge inside the card`).toBeGreaterThanOrEqual(frame.x);
    expect(box.x + box.width, `${name}: right edge inside the card`).toBeLessThanOrEqual(
      frame.x + frame.width,
    );
  }
}

async function openNoted(page: Page, id: string, panels: string[]): Promise<void> {
  await signInOwner(page, "en");
  await page.goto(`/dashboards/${id}?edit=true`, { timeout: STEP_MS });
  for (const panel of panels) {
    await expect(card(page, panel).locator(".panel-card__resize")).toBeVisible({
      timeout: STEP_MS,
    });
  }
}

const notesOf = (panel: Locator) => panel.locator(".panel-card__note, .panel-card__about-anchor");

/**
 * A selected panel's crowded header (#637, the 360 px picture of kalzit-visual #67): the title,
 * notes beside it, the grip, size, Edit, Duplicate and the menu. The title stays readable, every
 * control stays inside the card, and the notes stay where nothing else shows them.
 */
test.describe("a selected panel's crowded header", () => {
  test("360 px, no sheet: the notes stay, size and Edit go to the menu, title and controls fit", async ({
    page,
    world,
  }) => {
    await page.setViewportSize({ width: 360, height: 780 });
    const id = await seedNoted(world, [{ id: "series", x: 0, w: 24 }]);
    await openNoted(page, id, ["series"]);
    const series = card(page, "series");
    await expect(notesOf(series)).toHaveCount(2);
    await expect(notesOf(series).first()).toBeVisible();
    await series.locator(".panel-card__title").click();
    await expect(series).toHaveAttribute("aria-current", "true");
    await expect(page.locator(".dash-inspector")).toHaveCount(0);

    // Without the sheet the notes are the only place of the description and the time note.
    for (const note of await notesOf(series).all()) {
      await expect(note).toBeVisible();
    }
    await expect(series.locator(".panel-card__mini")).toBeHidden();
    await expect(series.locator(".panel-card__size")).toBeHidden();
    await headerFits(series);
    // Edit and Duplicate are in the panel's menu.
    await series.locator(".panel-menu__button").click();
    const menu = page.getByRole("menu");
    await expect(menu.getByRole("menuitem", { name: /^Edit\b/ }).first()).toBeVisible();
    await expect(
      menu.getByRole("menuitem", { name: t("dashboards.panel.duplicateNamed", { title: SERIES }) }),
    ).toBeVisible();
    await page.keyboard.press("Escape");
  });

  test("1280 px, three panels across with the sheet: the selected one leaves its notes to the sheet, its neighbours keep theirs", async ({
    page,
    world,
  }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    const id = await seedNoted(world, [
      { id: "a", x: 0, w: 8 },
      { id: "b", x: 8, w: 8 },
      { id: "c", x: 16, w: 8 },
    ]);
    await openNoted(page, id, ["a", "b", "c"]);
    const selected = card(page, "a");
    await selected.locator(".panel-card__title").click();
    await expect(selected).toHaveAttribute("aria-current", "true");
    await expect(page.locator(".dash-inspector")).toBeVisible();
    // Narrow enough that not all fit (the case the rule is for).
    const header = await selected
      .locator(".panel-card__header")
      .evaluate((element) => element.clientWidth);
    test.skip(header > 320, `the header is ${header} px wide here, room for everything`);

    for (const note of await notesOf(selected).all()) {
      await expect(note).toBeHidden();
    }
    await headerFits(selected);
    for (const neighbour of ["b", "c"]) {
      await expect(notesOf(card(page, neighbour)).first()).toBeVisible();
    }
    // What the header leaves out, the sheet shows: the description.
    await expect(
      page.locator(".dash-inspector").getByText("Hourly sales of the northern region."),
    ).toBeVisible();
  });
});

/**
 * The inspector's sheet docks like Grafana 13's edit pane (owner decision 15 Dec): a column of its
 * own, the panels' grid takes the width left and reflows its 24 columns, nothing lies under it;
 * its separator sets its width by keyboard, kept per person, and choosing another panel moves
 * nothing.
 */
test.describe("the inspector's sheet docks beside the panels", () => {
  for (const viewport of [
    { width: 1280, height: 900 },
    { width: 1500, height: 900 },
  ]) {
    test(`${viewport.width} px: the rightmost panel ends left of the sheet and the grid is the canvas less the sheet`, async ({
      page,
      world,
    }) => {
      await page.setViewportSize(viewport);
      await openEditing(page, world);
      const grid = await boxOf(page.locator(".dash-grid"));
      const before = await boxOf(card(page, "table"));
      await card(page, "series").locator(".panel-card__title").click();
      await expect(page.locator(".dash-sheet")).toBeVisible();
      await expectDocked(page, ["graph", "table", "series"]);
      // The grid narrowed: the panels keep their left edge in the first column.
      expect((await boxOf(card(page, "graph"))).x).toBe(grid.x);
      expect((await boxOf(card(page, "table"))).width).toBeLessThan(before.width);
      // Another panel selected: nothing moves, the sheet keeps its width.
      const sheet = await boxOf(page.locator(".dash-sheet"));
      const boxes = await Promise.all(
        ["graph", "table", "series"].map((id) => boxOf(card(page, id))),
      );
      await card(page, "table").locator(".panel-card__title").click();
      await expect(card(page, "table")).toHaveAttribute("aria-current", "true");
      expect(await boxOf(page.locator(".dash-sheet"))).toEqual(sheet);
      expect(
        await Promise.all(["graph", "table", "series"].map((id) => boxOf(card(page, id)))),
      ).toEqual(boxes);
    });
  }

  test("the separator sets the sheet's width with the keyboard, and the width is kept", async ({
    page,
    world,
  }) => {
    await page.setViewportSize({ width: 1500, height: 900 });
    await openEditing(page, world);
    await card(page, "series").locator(".panel-card__title").click();
    const separator = page.getByRole("separator", { name: t("dashboardTools.inspector.resize") });
    await expect(separator).toBeVisible();
    await expect(separator).toHaveAttribute("aria-orientation", "vertical");
    await expect(separator).toHaveAttribute("aria-valuenow", "352");
    const width = async () => (await boxOf(page.locator(".dash-sheet"))).width;
    const start = await width();

    await separator.focus();
    // The sheet is on the right: moving the separator left widens it.
    await page.keyboard.press("ArrowLeft");
    await expect(separator).toHaveAttribute("aria-valuenow", "368");
    await expect.poll(width).toBe(start + 16);
    await expectDocked(page, ["graph", "table", "series"]);
    await page.keyboard.press("Shift+ArrowRight");
    await expect(separator).toHaveAttribute("aria-valuenow", "304");
    await page.keyboard.press("Home");
    await expect(separator).toHaveAttribute("aria-valuenow", "280");
    await expect.poll(width).toBe(280);
    await expectDocked(page, ["graph", "table", "series"]);

    // Kept for this person: after a reload the sheet opens at the width it was left at.
    await page.reload();
    await expect(card(page, "series")).toBeVisible({ timeout: STEP_MS });
    await card(page, "series").locator(".panel-card__title").click();
    await expect(separator).toHaveAttribute("aria-valuenow", "280");
    await expect.poll(width).toBe(280);
  });
});
