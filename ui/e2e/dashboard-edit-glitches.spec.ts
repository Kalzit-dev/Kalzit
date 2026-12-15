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
 * inspector's drawer lies over a table's sticky heading, the graph's style sheet starts below
 * the graph's toolbar and no panel reaches past the window's edge.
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

/** The graph panel left, the table right (under the inspector's drawer), a series below. */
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
 * What the relation rules find on the page as it is now (after two frames). The drawer, the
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
  test(`${viewport.width}x${viewport.height}, graph panel ${graphHeight} rows high and selected: the drawer lies over the table's heading, the style sheet starts below the toolbar, no panel leaves the window`, async ({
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

    // The table's sticky heading under the drawer: what is on top where both lie is the drawer.
    // The whole heading row: its first cells may lie left of the drawer.
    const heading = card(page, "table").locator("thead tr").first();
    await expect(heading).toBeVisible();
    const [head, sheet] = await Promise.all([boxOf(heading), boxOf(drawer)]);
    expect(overlaps(head, sheet), "drawer covers the table heading").toBe(true);
    const x = Math.max(head.x, sheet.x) + 2;
    const y = head.y + head.height / 2;
    const onTop = await page.evaluate(
      ([px, py]) =>
        document.elementFromPoint(px as number, py as number)?.closest(".dash-inspector") != null,
      [x, y],
    );
    expect(onTop, "the drawer is on top of the table's heading").toBe(true);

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

    // Every panel within the window, the drawer still open, and no sideways scrolling.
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

  test("the table's sticky heading over the drawer, the style sheet's top under the toolbar, a panel cut off at the left", async ({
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

    // The drawer on the layer it had (the sticky column's) and the panels without a layer of
    // their own: the table's heading row is drawn over the drawer. Written through the CSSOM,
    // which the page's CSP allows.
    await page.locator(".dash-inspector").evaluate((drawer: HTMLElement) => {
      drawer.style.zIndex = "var(--z-sticky-column)";
    });
    await card(page, "table").evaluate((table: HTMLElement) => {
      table.style.isolation = "auto";
    });
    await expect.poll(rules).toEqual(["sheet-under-sticky"]);
    await page.locator(".dash-inspector").evaluate((drawer: HTMLElement) => {
      drawer.style.zIndex = "";
    });
    await card(page, "table").evaluate((table: HTMLElement) => {
      table.style.isolation = "";
    });
    await expect.poll(rules).toEqual([]);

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

/**
 * A phone, the panel selected in edit mode (#637, the 360 px picture of kalzit-visual #67): its
 * header holds the title, notes beside it (time override, description), the grip, size, Edit,
 * Duplicate and the menu. The title stays readable and every control stays inside the card.
 */
test.describe("a selected panel's header on a phone", () => {
  test.use({ viewport: { width: 360, height: 780 } });

  test("360 px: the title is visible and every header control lies inside the card", async ({
    page,
    world,
  }) => {
    const owner = await Api.owner();
    let id: string;
    try {
      id = await owner.createDashboard({
        schemaVersion: 1,
        title: unique("Phone header"),
        timeRange: { from: "now-6h", to: "now" },
        panels: [
          {
            id: "series",
            type: "timeseries",
            title: SERIES,
            description: "Hourly sales of the northern region.",
            timeFrom: "now-1h",
            timeShift: "1d",
            grid: { x: 0, y: 0, w: 24, h: 8 },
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
    await signInOwner(page, "en");
    await page.goto(`/dashboards/${id}?edit=true`, { timeout: STEP_MS });
    const series = card(page, "series");
    await expect(series.locator(".panel-card__resize")).toBeVisible({ timeout: STEP_MS });
    await series.locator(".panel-card__title").click();
    await expect(series).toHaveAttribute("aria-current", "true");
    await expect(series.locator(".panel-card__mini, .panel-card__size").first()).toBeVisible();

    const frame = await boxOf(series);
    const title = series.locator(".panel-card__title");
    await expect(title).toBeVisible();
    // "Sales" whole, not cut to an ellipsis (on 15 Dec it was 8 px wide, nothing readable).
    expect(
      await title.evaluate((element) => element.scrollWidth <= element.clientWidth + 1),
      "the title shown whole",
    ).toBe(true);
    expect((await boxOf(title)).width, "title width").toBeGreaterThan(0);
    const controls = series.locator(".panel-card__header :is(button, a, [role='button'])");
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
  });
});
