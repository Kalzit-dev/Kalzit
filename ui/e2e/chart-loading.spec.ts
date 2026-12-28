import type { Page } from "@playwright/test";
import { Api, unique } from "./support/api";
import { DENSE_ROWS } from "./support/fixture-db";
import { t } from "./support/i18n";
import { expect, signInOwner, test } from "./support/test";

/**
 * The chart's code (uPlot) loads with the first time series panel. A large result waits for it
 * with an empty plot in its final place; if the code cannot be loaded, the chart is drawn as SVG.
 */

const CHART_CODE = /\/assets\/UplotTimeSeriesChart-[^/]+\.js$/;

/** A dashboard with one panel: 100,000 rows of two series, or a text without a chart. */
async function dashboard(sourceId: string, type: "timeseries" | "text"): Promise<string> {
  const owner = await Api.owner();
  try {
    return await owner.createDashboard({
      schemaVersion: 1,
      title: unique("Chart code"),
      timeRange: { from: "now-30h", to: "now" },
      panels: [
        {
          id: "p",
          type,
          title: "Dense",
          grid: { x: 0, y: 0, w: 24, h: 8 },
          ...(type === "text"
            ? { targets: [], options: { content: "No chart here" } }
            : {
                targets: [
                  {
                    refId: "A",
                    datasourceId: sourceId,
                    query: { sql: "SELECT ts AS time, a, b FROM dense ORDER BY ts" },
                  },
                ],
              }),
        },
      ],
    });
  } finally {
    await owner.dispose();
  }
}

const plot = (page: Page) => page.getByRole("group", { name: "Dense", exact: true }).last();

test("a large chart waits for its code in its final place, and never draws as SVG", async ({
  page,
  world,
}) => {
  const id = await dashboard(world.sourceId, "timeseries");
  await signInOwner(page);
  let release = () => {};
  const held = new Promise<void>((done) => {
    release = done;
  });
  await page.route(CHART_CODE, async (route) => {
    await held;
    await route.continue();
  });
  const answered = page.waitForResponse(/\/panels\/[^/]+\/query$/);
  await page.goto(`/dashboards/${id}`);
  const answer = (await (await answered).json()) as {
    results: { A: { result: { frame: { fields: { values: unknown[] }[] } } } };
  };
  expect(answer.results.A.result.frame.fields[0]?.values).toHaveLength(DENSE_ROWS);

  await page.evaluate(() => {
    const seen = window as unknown as { svgSeen: boolean };
    seen.svgSeen = document.querySelector("svg.ts__svg") !== null;
    new MutationObserver(() => {
      seen.svgSeen ||= document.querySelector("svg.ts__svg") !== null;
    }).observe(document.body, { childList: true, subtree: true });
  });
  const waiting = page.locator('.ts__plot[aria-busy="true"]');
  await expect(waiting).toBeVisible();
  await expect(waiting.getByRole("status")).toHaveText(t("common.loading"));
  const legend = page.locator(".viz-legend");
  const before = { plot: await waiting.boundingBox(), legend: await legend.boundingBox() };

  release();
  await expect(page.locator(".ts__uplot canvas")).toBeVisible();
  await expect(page.locator('.ts__plot[aria-busy="true"]')).toHaveCount(0);
  const after = {
    plot: await page.locator(".ts__plot").boundingBox(),
    legend: await legend.boundingBox(),
  };
  expect(after).toEqual(before);
  expect(await page.evaluate(() => (window as unknown as { svgSeen: boolean }).svgSeen)).toBe(
    false,
  );
});

test("a large chart whose code is missing draws as SVG, and the next result tries again", async ({
  page,
  world,
  consoleGuard,
  glitches,
}) => {
  // The failed load is what this test provokes.
  consoleGuard.allow(/Failed to load resource.*\/assets\//);
  consoleGuard.allow(/status of 404.*\/assets\//);
  glitches.allow("chunk-load-failed", /\/assets\/|preload|dynamically imported/, "provoked");
  const id = await dashboard(world.sourceId, "timeseries");
  await signInOwner(page);
  let gone = true;
  await page.route(CHART_CODE, (route) =>
    gone
      ? route.fulfill({ status: 404, contentType: "text/plain", body: "Not Found" })
      : route.continue(),
  );
  const refused = page.waitForResponse((response) =>
    CHART_CODE.test(new URL(response.url()).pathname),
  );
  await page.goto(`/dashboards/${id}`);
  expect((await refused).status()).toBe(404);
  await expect(page.locator("svg.ts__svg .ts__line")).toHaveCount(2, { timeout: 15_000 });
  await expect(plot(page)).not.toHaveAttribute("aria-busy", "true");
  // The page's own alert regions stand empty from the start; none may say anything.
  await expect(page.getByRole("alert").filter({ hasText: /\S/ })).toHaveCount(0);

  // The code is there again: the next result brings the canvas, without a reload.
  gone = false;
  await page
    .getByRole("button", { name: t("dashboards.refresh"), exact: true })
    .first()
    .click();
  await expect(page.locator(".ts__uplot canvas")).toBeVisible();
  await expect(page.locator("svg.ts__svg")).toHaveCount(0);
  await expect(page.getByRole("alert").filter({ hasText: /\S/ })).toHaveCount(0);
});

test("a dashboard without a chart does not fetch the chart's code", async ({ page, world }) => {
  const asked: string[] = [];
  page.on("request", (request) => {
    if (CHART_CODE.test(new URL(request.url()).pathname)) asked.push(request.url());
  });
  await signInOwner(page);
  await page.goto(`/dashboards/${await dashboard(world.sourceId, "text")}`);
  await expect(page.getByText("No chart here")).toBeVisible();
  await page.waitForLoadState("networkidle");
  expect(asked).toEqual([]);
  // The same listener does see it where a chart is.
  await page.goto(`/dashboards/${await dashboard(world.sourceId, "timeseries")}`);
  await expect(page.locator(".ts__uplot canvas")).toBeVisible();
  expect(asked.length).toBeGreaterThan(0);
});
