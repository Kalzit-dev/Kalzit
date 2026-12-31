import type { Locator } from "@playwright/test";
import { expect, signInOwner, test } from "../support/test";
import { board, oddSource, target } from "./panels-support";

let odd = "";
test.beforeAll(async () => {
  odd = await oddSource();
});
test.use({ viewport: { width: 1600, height: 1000 }, sentinels: false });

const card = (page: import("@playwright/test").Page, name: string) =>
  page.getByRole("article", { name, exact: true });

/** Texts of a drawing that stand outside of it (and are cut there), with by how many px. */
const cut = (texts: Locator) =>
  texts.evaluateAll((all) =>
    all.flatMap((el) => {
      const svg = (el as SVGElement).ownerSVGElement?.getBoundingClientRect();
      const box = el.getBoundingClientRect();
      if (svg === undefined || box.width === 0) return [];
      const by = Math.max(svg.left - box.left, box.right - svg.right);
      return by > 2 ? [`"${el.textContent}" by ${Math.round(by)} px`] : [];
    }),
  );

test("PANELS-20 a histogram's count axis names each line with its own count", async ({ page }) => {
  const id = await board([
    { id: "one", type: "histogram", targets: [target(odd, "SELECT 5.0 AS v UNION ALL SELECT 9.0")] },
    { id: "ten", type: "histogram", targets: [target(odd, "SELECT v / 20 AS v FROM gaps")] },
  ]);
  await signInOwner(page);
  await page.goto(`/dashboards/${id}`);
  for (const name of ["one", "ten"]) {
    const labels = card(page, name).locator('text.ts__label[text-anchor="end"]');
    await expect(labels.first()).toBeVisible();
    const numbers = (await labels.allTextContents()).map(Number);
    console.log(`HUNT counts ${name}`, JSON.stringify(numbers));
    expect(numbers.length).toBeGreaterThan(2);
    const steps = numbers.slice(1).map((n, i) => Math.abs(n - (numbers[i] as number)));
    expect.soft(new Set(steps).size, `${name}: evenly spaced lines named ${numbers.join(", ")}`).toBe(1);
    expect.soft(new Set(numbers).size, `${name}: no name twice`).toBe(numbers.length);
  }
});

test("PANELS-21 a heatmap's row names keep their first digits", async ({ page }) => {
  const id = await board([
    { id: "p", type: "heatmap", targets: [target(odd, "SELECT ts AS time, b * 1000 AS b FROM waves")] },
    { id: "n", type: "heatmap", targets: [target(odd, "SELECT ts AS time, b * -1000 AS b FROM waves")] },
  ]);
  await signInOwner(page);
  await page.goto(`/dashboards/${id}`);
  for (const name of ["p", "n"]) {
    const labels = card(page, name).locator('text.ts__label[text-anchor="end"]');
    await expect(labels.first()).toBeVisible();
    expect.soft(await cut(labels), `${name}: names cut at the left edge`).toEqual([]);
  }
});

test("PANELS-22 a gauge shows the whole number", async ({ page }) => {
  const id = await board([
    {
      id: "p",
      type: "gauge",
      grid: { x: 0, y: 0, w: 8, h: 7 },
      targets: [target(odd, "SELECT 1234567890 AS a, 21474836480 AS b")],
    },
  ]);
  await signInOwner(page);
  await page.goto(`/dashboards/${id}`);
  const texts = card(page, "p").locator(".gauge__text");
  await expect(texts).toHaveCount(2);
  await expect(texts.first()).toHaveText("1,234,567,890");
  await page.waitForTimeout(500);
  await page.screenshot({ path: test.info().outputPath("gauge.png") });
  expect(await cut(texts), "numbers wider than their gauge").toEqual([]);
});

test("PANELS-23 a trend over one row draws its point", async ({ page }) => {
  const id = await board([
    { id: "two", type: "trend", targets: [target(odd, "SELECT a, b FROM waves WHERE a < 12 ORDER BY a")] },
    { id: "one", type: "trend", targets: [target(odd, "SELECT a, b FROM waves WHERE a < 11")] },
  ]);
  await signInOwner(page);
  await page.goto(`/dashboards/${id}`);
  const ink: Record<string, number> = {};
  for (const name of ["two", "one"]) {
    const canvas = card(page, name).locator("canvas").first();
    await expect(canvas).toBeVisible();
    await page.waitForTimeout(700);
    ink[name] = await canvas.evaluate((c) => {
      const el = c as HTMLCanvasElement;
      const data = el.getContext("2d")?.getImageData(0, 0, el.width, el.height).data ?? [];
      let n = 0;
      for (let i = 0; i < data.length; i += 4) {
        if ((data[i] ?? 255) < 70 && (data[i + 1] ?? 255) < 70 && (data[i + 3] ?? 0) > 200) n++;
      }
      return n;
    });
  }
  await page.screenshot({ path: test.info().outputPath("trend.png") });
  console.log("HUNT trend ink", JSON.stringify(ink));
  expect(ink.two, "control: two rows draw a line").toBeGreaterThan(50);
  expect(ink.one, "one row draws a point").toBeGreaterThan(5);
});

test("PANELS-24 an XY chart draws the points at its edges whole", async ({ page }) => {
  const id = await board([
    { id: "one", type: "xy", targets: [target(odd, "SELECT a, b FROM waves WHERE a < 11")] },
    { id: "all", type: "xy", targets: [target(odd, "SELECT a, b FROM waves")] },
  ]);
  await signInOwner(page);
  await page.goto(`/dashboards/${id}`);
  for (const name of ["one", "all"]) {
    const points = card(page, name).locator(".xy__point");
    await expect(points.first()).toBeAttached();
    const found = await points.evaluateAll((all) => {
      const svg = (all[0] as SVGElement).ownerSVGElement as SVGSVGElement;
      const clip = svg.querySelector("clipPath rect") as SVGRectElement;
      const v = (k: "x" | "y" | "width" | "height") => clip[k].baseVal.value;
      return all.flatMap((p) => {
        const b = (p as SVGGraphicsElement).getBBox();
        const by = Math.max(
          v("x") - b.x,
          v("y") - b.y,
          b.x + b.width - v("x") - v("width"),
          b.y + b.height - v("y") - v("height"),
        );
        return by > 0.5 ? [`${Math.round((by / b.width) * 100)} % of the width cut`] : [];
      });
    });
    expect.soft(found, `${name}: points cut at the edge`).toEqual([]);
  }
});

test("PANELS-25 the last names of the axes are whole", async ({ page }) => {
  const id = await board([
    { id: "history", type: "status-history", targets: [target(odd, "SELECT ts AS time, a FROM waves ORDER BY ts")] },
    { id: "histogram", type: "histogram", targets: [target(odd, "SELECT a, b FROM waves WHERE a < 11")] },
    { id: "wide", type: "histogram", targets: [target(odd, "SELECT a * 100000 AS a FROM waves")] },
  ]);
  await signInOwner(page);
  await page.goto(`/dashboards/${id}`);
  for (const name of ["history", "histogram", "wide"]) {
    const texts = card(page, name).locator("svg text");
    await expect(texts.first()).toBeVisible();
    expect.soft(await cut(texts), `${name}: names cut at the edge`).toEqual([]);
  }
});

test("PANELS-26 a pie over negative numbers does not say that there are no numbers", async ({ page }) => {
  const id = await board([
    { id: "p", type: "piechart", targets: [target(odd, "SELECT name, neg - 100 AS neg FROM kinds")] },
  ]);
  await signInOwner(page);
  await page.goto(`/dashboards/${id}`);
  const empty = card(page, "p").locator(".panel-empty");
  await expect(empty).toBeVisible();
  expect(await empty.innerText(), "three rows with a number each").not.toContain("No number fields");
});
