import type { Locator, Page } from "@playwright/test";
import { Api, unique } from "./support/api";
import { expect, signInOwner, test } from "./support/test";

/**
 * A time axis says which day a time belongs to: over midnight the first label and the first label
 * of each new day name it, on the canvas chart as on the SVG ones, on a phone and on a wide
 * monitor. Within one day there are only times.
 */
const OVER_MIDNIGHT = "from=2026-11-10T18:00:00.000Z&to=2026-11-12T06:00:00.000Z";
const ONE_DAY = "from=2026-11-10T08:00:00.000Z&to=2026-11-10T20:00:00.000Z";

let dashboardId = "";

test.beforeAll(async ({ world }) => {
  const owner = await Api.owner();
  // Every row, whatever the range: the axis shows the range, also with the points outside it.
  const targets = [
    {
      refId: "A",
      datasourceId: world.sourceId,
      query: { sql: "SELECT ts AS time, amount FROM sales WHERE region = 'Nord' ORDER BY ts" },
    },
  ];
  const panel = (id: string, y: number) => ({
    id,
    type: id,
    title: id,
    grid: { x: 0, y, w: 24, h: 8 },
    targets,
    options: {},
  });
  dashboardId = await owner.createDashboard({
    schemaVersion: 1,
    title: unique("Days on the axis"),
    timeRange: { from: "now-6h", to: "now" },
    variables: [],
    panels: [panel("timeseries", 0), panel("heatmap", 8), panel("state-timeline", 16)],
  });
  await owner.dispose();
});

test.afterAll(async () => {
  if (dashboardId !== "") {
    const owner = await Api.owner();
    await owner.trashDashboard(dashboardId);
    await owner.dispose();
  }
});

interface Label {
  text: string;
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** Keeps the texts of a canvas's last drawing, since a canvas does not tell what stands on it. */
async function recordCanvasTexts(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const drawn = new WeakMap<HTMLCanvasElement, unknown[]>();
    const { fillText, clearRect } = CanvasRenderingContext2D.prototype;
    CanvasRenderingContext2D.prototype.clearRect = function (...args) {
      drawn.set(this.canvas, []);
      clearRect.apply(this, args);
    };
    CanvasRenderingContext2D.prototype.fillText = function (text, x, y, ...rest) {
      const at = this.getTransform().transformPoint({ x, y });
      const size = this.measureText(text);
      const list = drawn.get(this.canvas) ?? [];
      list.push({
        text,
        left: at.x - size.actualBoundingBoxLeft,
        right: at.x + size.actualBoundingBoxRight,
        top: at.y - size.actualBoundingBoxAscent,
        bottom: at.y + size.actualBoundingBoxDescent,
      });
      drawn.set(this.canvas, list);
      fillText.call(this, text, x, y, ...rest);
    };
    Object.assign(window, { canvasTexts: (canvas: HTMLCanvasElement) => drawn.get(canvas) ?? [] });
  });
}

/** The owner's own format and time zone, whatever a spec beside this one sets for the organization. */
async function americanDates(page: Page): Promise<void> {
  await page.route(/\/api\/me\/preferences$/, async (route) => {
    if (route.request().method() !== "GET") {
      await route.fallback();
      return;
    }
    const response = await route.fetch();
    const preferences = (await response.json()) as Record<string, unknown>;
    await route.fulfill({
      response,
      json: { ...preferences, regionalFormat: "en-US", timeZone: "UTC" },
    });
  });
}

const TIME = /^\d{1,2}:\d{2}\s[AP]M$/;
const DATE = /^\d{2}\/\d{2}$/;
const isTimeLabel = ({ text }: Label) => TIME.test(text) || DATE.test(text);

/** The labels of a panel's time axis and the box they have to stay in. */
async function axisOf(card: Locator): Promise<{ labels: Label[]; width: number; height: number }> {
  const canvas = card.locator(".ts__uplot canvas");
  if ((await canvas.count()) > 0) {
    const all = await canvas.evaluate((element) => {
      const { canvasTexts } = window as unknown as {
        canvasTexts: (canvas: HTMLCanvasElement) => Label[];
      };
      const { width, height } = element as HTMLCanvasElement;
      return { labels: canvasTexts(element as HTMLCanvasElement), width, height };
    });
    return { ...all, labels: all.labels.filter(isTimeLabel) };
  }
  const all = await card.evaluate((element) => {
    const own = element.getBoundingClientRect();
    return {
      labels: [...element.querySelectorAll(".ts__label")].map((label) => {
        const box = label.getBoundingClientRect();
        return {
          text: label.textContent ?? "",
          left: box.left - own.left,
          right: box.right - own.left,
          top: box.top - own.top,
          bottom: box.bottom - own.top,
        };
      }),
      width: own.width,
      height: own.height,
    };
  });
  return { ...all, labels: all.labels.filter(isTimeLabel) };
}

/** No label is cut at the chart's edges and no two lie over each other. */
function expectReadable({ labels, width, height }: Awaited<ReturnType<typeof axisOf>>): void {
  for (const label of labels) {
    expect(label.left, label.text).toBeGreaterThanOrEqual(0);
    expect(label.right, label.text).toBeLessThanOrEqual(width);
    expect(label.bottom, label.text).toBeLessThanOrEqual(height);
  }
  labels.forEach((one, i) => {
    for (const other of labels.slice(i + 1)) {
      const apart =
        one.right < other.left ||
        other.right < one.left ||
        one.bottom <= other.top + 1 ||
        other.bottom <= one.top + 1;
      expect(apart, `${one.text} and ${other.text}`).toBe(true);
    }
  });
}

const datesOf = (labels: readonly Label[]) =>
  labels.filter(({ text }) => DATE.test(text)).map(({ text }) => text);

for (const width of [2560, 360]) {
  test(`the days stand on every time axis over midnight at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1440 });
    await recordCanvasTexts(page);
    await americanDates(page);
    await signInOwner(page);
    await page.goto(`/dashboards/${dashboardId}?${OVER_MIDNIGHT}`);
    for (const id of ["timeseries", "heatmap", "state-timeline"]) {
      await test.step(id, async () => {
        const card = page.locator(`[data-panel-id="${id}"]`);
        await card.scrollIntoViewIfNeeded();
        if (id === "timeseries") await expect(card.locator(".ts__uplot canvas")).toBeVisible();
        await expect.poll(async () => datesOf((await axisOf(card)).labels)).toContain("11/11");
        const axis = await axisOf(card);
        expectReadable(axis);
        if (width === 2560) {
          // Six in the evening to six in the morning, two nights on: each day named once. The state
          // timeline has a label every twelve hours, so none on the first evening.
          const days = id === "state-timeline" ? ["11/11", "11/12"] : ["11/10", "11/11", "11/12"];
          expect(datesOf(axis.labels)).toEqual(days);
          const times = axis.labels.filter(({ text }) => TIME.test(text)).length;
          expect(times).toBeGreaterThan(days.length - 1);
        }
      });
    }
  });
}

test("within one day a wide time axis has only times", async ({ page }) => {
  await page.setViewportSize({ width: 2560, height: 1440 });
  await recordCanvasTexts(page);
  await americanDates(page);
  await signInOwner(page);
  await page.goto(`/dashboards/${dashboardId}?${ONE_DAY}`);
  for (const id of ["timeseries", "heatmap", "state-timeline"]) {
    const card = page.locator(`[data-panel-id="${id}"]`);
    await card.scrollIntoViewIfNeeded();
    if (id === "timeseries") await expect(card.locator(".ts__uplot canvas")).toBeVisible();
    await expect.poll(async () => (await axisOf(card)).labels.length).toBeGreaterThan(2);
    const axis = await axisOf(card);
    expectReadable(axis);
    expect(datesOf(axis.labels), id).toEqual([]);
  }
});
