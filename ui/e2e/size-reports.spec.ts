import type { Locator, Page } from "@playwright/test";
import { Api, unique } from "./support/api";
import { busyAtWill } from "./support/busyAtWill";
import { expect, signInOwner, test } from "./support/test";

/**
 * Charts follow the size of their box, and the render that does so never makes the dashboard's
 * toolbar ask for the sizes of its controls again in the same frame (docs/quality/ui/
 * resize-observer.md, RO-1): the browser then says "ResizeObserver loop completed with undelivered
 * notifications", which the console guard turns into a failure. The same holds for the panel
 * editor's column, whose height follows its content on a phone.
 */

async function smallDashboard(sourceId: string): Promise<string> {
  const owner = await Api.owner();
  try {
    const sql = (query: string) => [{ refId: "A", datasourceId: sourceId, query: { sql: query } }];
    return await owner.createDashboard({
      schemaVersion: 1,
      title: unique("Size reports"),
      timeRange: { from: "now-6h", to: "now" },
      variables: [
        {
          name: "region",
          label: "Region",
          type: "query",
          datasourceId: sourceId,
          query: { sql: "SELECT DISTINCT 'Sales region ' || region AS r FROM sales LIMIT 2" },
        },
      ],
      panels: [
        {
          id: "load",
          type: "timeseries",
          title: "Load",
          grid: { x: 0, y: 0, w: 5, h: 5 },
          targets: sql("SELECT ts AS time, amount FROM sales ORDER BY ts"),
        },
        {
          id: "bars",
          type: "bar",
          title: "Sales",
          grid: { x: 5, y: 0, w: 7, h: 5 },
          targets: sql("SELECT region, SUM(amount) AS total FROM sales GROUP BY region"),
        },
      ],
    });
  } finally {
    await owner.dispose();
  }
}

/**
 * How far a panel's drawing is from its box's width once the frame that lays out a change by `px`
 * is painted: a chart is never shown at its old size in a box of a new one.
 */
const offAfter = (card: Locator, px: number) =>
  card.evaluate(async (element, change) => {
    const box = element.querySelector<HTMLElement>(".panel-content__viz");
    if (box === null) throw new Error("no drawing");
    box.style.marginInlineEnd = `${change}px`;
    // The next frame lays the box out; at the start of the one after it is painted.
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    const plot = element.querySelector(".ts__plot, .bar__svg");
    const drawn = element.querySelector(".u-wrap, .bar__svg");
    if (plot === null || drawn === null) throw new Error("no chart");
    const room = (drawn === plot ? (plot.parentElement ?? plot) : plot).clientWidth;
    return Math.abs(drawn.getBoundingClientRect().width - room);
  }, px);

const chart = (page: Page) => page.locator('[data-panel-id="load"]');

// The dashboard's toolbar keeps its words at the first width and drops them at the second.
for (const width of [1440, 1024]) {
  test(`a variable that loads while a chart takes a new size sets off no loop at ${width} px`, async ({
    page,
    world,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    const id = await smallDashboard(world.sourceId);
    let answer = () => {};
    const asked = new Promise<void>((done) => {
      answer = done;
    });
    await page.addInitScript(busyAtWill);
    await page.route(/\/variables\/region\/options/, async (route) => {
      await asked;
      await route.continue();
    });
    await signInOwner(page);
    await page.goto(`/dashboards/${id}`);
    await expect(chart(page).locator("canvas").first()).toBeVisible();
    // No region is chosen before they load; the first one is then, which takes the empty entry out.
    const chosen = page.getByRole("combobox", { name: "Region" });
    await expect(chosen).toBeVisible();
    await expect(chosen).not.toContainText("Sales region");

    // The options arrive, but what React does with them waits for its next turn.
    await page.evaluate(() => {
      (window as unknown as { kzBusy: boolean }).kzBusy = true;
    });
    const loaded = page.waitForResponse(/\/variables\/region\/options/);
    answer();
    await (await loaded).finished();
    await page.waitForTimeout(300);
    // In that moment the chart's box becomes narrower.
    expect(await offAfter(chart(page), 40)).toBeLessThanOrEqual(1);
    await page.evaluate(() => (window as unknown as { kzTurn: () => void }).kzTurn());

    await expect(chosen).toContainText("Sales region");
  });
}

test("the query editor that arrives with a variable's values sets off no loop on a phone", async ({
  page,
  world,
}) => {
  // Below each other, the preview and the queries are as high as what they hold, and the query
  // editor is higher than the plain field that stands in for it while it loads.
  await page.setViewportSize({ width: 360, height: 900 });
  await page.addInitScript(busyAtWill);
  // In this order: React draws the values of the variable at once, and with them everything that
  // waits for its turn by then. The editor, arriving after them, is what waits.
  const late = [/\/variables\/region\/options/, /\/assets\/CodeMirrorEditor-[^/]*\.js/].map(
    (address) => {
      let arrive = () => {};
      const held = new Promise<void>((done) => {
        arrive = done;
      });
      return { address, held, arrive: () => arrive() };
    },
  );
  for (const { address, held } of late) {
    await page.route(address, async (route) => {
      await held;
      await route.continue();
    });
  }
  await signInOwner(page);
  await page.goto(`/dashboards/${world.dashboardId}/panels/p1/edit`);
  const plain = page.locator(".editor-splits__lower textarea").first();
  await expect(plain).toBeVisible();
  // Everything else is there: the preview itself waits for the region.
  await expect(page.getByRole("combobox", { name: "Data source" })).toContainText(world.sourceName);
  await expect(page.getByRole("combobox", { name: "Region" })).toBeVisible();

  // Both arrive, but what React does with them waits for its next turn.
  await page.evaluate(() => {
    (window as unknown as { kzBusy: boolean }).kzBusy = true;
  });
  for (const { address, arrive } of late) {
    const loaded = page.waitForResponse(address);
    arrive();
    await (await loaded).finished();
  }
  await page.waitForTimeout(300);
  await expect(plain).toBeVisible();
  // In that moment the column changes its height.
  await page.locator(".editor-splits__lower").evaluate(async (element) => {
    (element as HTMLElement).style.marginBottom = "12px";
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  });
  await page.evaluate(() => (window as unknown as { kzTurn: () => void }).kzTurn());

  await expect(page.locator(".editor-splits__lower .cm-editor").first()).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Region" })).toContainText("Nord");
});

test("charts follow their box in the same frame, and in full view", async ({ page, world }) => {
  await page.setViewportSize({ width: 1440, height: 800 });
  const id = await smallDashboard(world.sourceId);
  await signInOwner(page);
  await page.goto(`/dashboards/${id}`);
  const cards = [chart(page), page.locator('[data-panel-id="bars"]')];
  for (const card of cards) await expect(card.locator("canvas, .bar__rect").first()).toBeVisible();
  for (const card of cards) {
    for (const px of [40, 120, 0]) expect(await offAfter(card, px)).toBeLessThanOrEqual(1);
  }
  // A panel shown alone takes the whole page, then a smaller window.
  await page.goto(`/dashboards/${id}?viewPanel=load`);
  await expect(chart(page).locator("canvas").first()).toBeVisible();
  for (const size of [
    { width: 1000, height: 600 },
    { width: 1600, height: 900 },
  ]) {
    await page.setViewportSize(size);
    expect(await offAfter(chart(page), 0), `${size.width} px`).toBeLessThanOrEqual(1);
  }
});
