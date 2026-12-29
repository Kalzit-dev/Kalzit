import type { Locator, Page } from "@playwright/test";
import { Api, unique } from "./support/api";
import { expect, signInOwner, test } from "./support/test";

/**
 * Charts follow the size of their box, and the render that does so never makes the dashboard's
 * toolbar ask for the sizes of its controls again in the same frame (docs/quality/ui/
 * resize-observer.md, RO-1): the browser then says "ResizeObserver loop completed with undelivered
 * notifications", which the console guard turns into a failure.
 */

/** A busy page, at will: while `window.kzBusy` is set, React's own turns wait. */
function busyAtWill(): void {
  const page = window as unknown as { kzBusy: boolean; kzTurn: () => void };
  const waiting: (() => void)[] = [];
  page.kzBusy = false;
  page.kzTurn = () => {
    page.kzBusy = false;
    for (const run of waiting.splice(0)) run();
  };
  const post = MessagePort.prototype.postMessage;
  // React's scheduler wakes itself with an empty message; every other message passes.
  MessagePort.prototype.postMessage = function (this: MessagePort, ...message: unknown[]) {
    const send = () => Reflect.apply(post, this, message);
    if (page.kzBusy && message.length === 1 && message[0] === null) waiting.push(send);
    else send();
  } as typeof post;
}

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
