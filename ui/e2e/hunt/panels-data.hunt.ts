import { readFile } from "node:fs/promises";
import type { Page } from "@playwright/test";
import { Api, OWNER, unique } from "../support/api";
import { t } from "../support/i18n";
import { MONGO_FIXTURE, serviceAddress } from "../support/services";
import { expect, signInOwner, test } from "../support/test";
import { board, HOUR, oddSource, openEditor, pane, target, typeOver } from "./panels-support";

/** Odd data in every panel type, exports, clock changes, steps. */

let odd = "";
test.beforeAll(async () => {
  odd = await oddSource();
});
test.use({ viewport: { width: 1600, height: 1000 }, sentinels: false });

const TYPES = [
  "timeseries", "stat", "gauge", "bargauge", "bar", "table", "piechart", "histogram", "xy",
  "trend", "heatmap", "state-timeline", "status-history", "map",
];
const LONG = "A very long measurement name that goes on and on without a break ".repeat(3).trim();
const w = (a: string, b: string, rest = "") => `SELECT ts AS time, ${a}, ${b} FROM waves ${rest}`;
const SETS: Record<string, string> = {
  empty: w("a", "b", "WHERE 1 = 0"),
  one: w("a", "b", "ORDER BY ts LIMIT 1"),
  nulls: w("NULL AS a", "NULL AS b", "ORDER BY ts"),
  partnull: w("CASE WHEN a > 40 THEN a END AS a", "b", "ORDER BY ts"),
  negative: w("-a AS a", "-1000 * b AS b", "ORDER BY ts"),
  huge: w("a * 1e300 AS a", "b * 1e15 AS b", "ORDER BY ts"),
  tiny: w("a * 1e-12 AS a", "b * 1e-9 AS b", "ORDER BY ts"),
  same: w("5 AS a", "0 AS b", "ORDER BY ts"),
  twins: w("a AS v", "b AS v", "ORDER BY ts"),
  long: w(`a AS "${LONG}"`, "b", "ORDER BY ts"),
  mixed: w("CASE WHEN a > 40 THEN a ELSE 'n/a' END AS a", "b", "ORDER BY ts"),
  names: "SELECT name, SUM(v) AS v, 3 AS w FROM (SELECT NULL AS name, 1 AS v UNION ALL SELECT '', 2 UNION ALL SELECT 'x', 3 UNION ALL SELECT 'x ', 4) GROUP BY rowid, name",
  gaps: "SELECT ts AS time, v AS a, v * 2 AS b FROM gaps ORDER BY ts",
};

for (const [name, sql] of Object.entries(SETS)) {
  test(`PANELS-ODD ${name}: no panel shows broken numbers`, async ({ page }) => {
    const id = await board(TYPES.map((type) => ({ id: type, type, targets: [target(odd, sql)] })));
    await signInOwner(page);
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.setViewportSize({ width: 1600, height: 2600 });
    await page.goto(`/dashboards/${id}`);
    await page.waitForTimeout(5_000);
    const found = await page.evaluate(() =>
      [...document.querySelectorAll("article")].flatMap((card) => {
        const title = card.querySelector("h2")?.textContent ?? "";
        const out: string[] = [];
        const bad = /NaN|Infinity|undefined|\[object/;
        const text = (card as HTMLElement).innerText;
        if (bad.test(text)) out.push(`${title} text: ${text.slice(0, 200)}`);
        for (const el of card.querySelectorAll("svg, svg *")) {
          for (const a of el.attributes) {
            if (bad.test(a.value)) {
              out.push(`${title} <${el.tagName} ${a.name}="${a.value.slice(0, 80)}">`);
              break;
            }
          }
        }
        return [...new Set(out)].slice(0, 5);
      }),
    );
    const texts = await page.locator("article").evaluateAll((all) =>
      all.map((a) => (a as HTMLElement).innerText.replace(/\s+/g, " ").slice(0, 260)),
    );
    console.log(`HUNT odd ${name}\n${texts.join("\n")}\n${found.join("\n")}`);
    await page.screenshot({ path: test.info().outputPath(`odd-${name}.png`) });
    await test.info().attach("board", { path: test.info().outputPath(`odd-${name}.png`), contentType: "image/png" });
    expect(texts.length).toBe(TYPES.length);
    expect(errors).toEqual([]);
    expect(found).toEqual([]);
  });
}

test("PANELS-12 moving a map layer moves its sizes in the form", async ({ page }) => {
  const layer = (from: number, to: number) => ({
    kind: "points", place: "coords", latField: "lat", lonField: "lon", valueField: "v", sizeFrom: from, sizeTo: to,
  });
  const id = await board([
    {
      id: "p",
      type: "map",
      targets: [target(odd, "SELECT 53.5 AS lat, 10.0 AS lon, 3 AS v UNION ALL SELECT 48.1, 11.5, 9")],
      options: { layers: [layer(4, 10), layer(12, 28)] },
    },
  ]);
  await signInOwner(page);
  await openEditor(page, id, "p");
  const to = pane(page).getByLabel(t("map.editor.sizeTo"), { exact: true });
  await expect(to).toHaveCount(2);
  await expect(to.nth(0)).toHaveValue("10");
  await expect(to.nth(1)).toHaveValue("28");
  await pane(page).getByRole("button", { name: t("map.editor.down"), exact: true }).first().click();
  await expect(to.nth(0), "the layer with the sizes 12 to 28 is now the first").toHaveValue("28");
});

test("PANELS-13 the footer's last date follows the regional format like the cells", async ({
  pageAs,
}) => {
  const owner = await Api.owner();
  const member = await owner.createMember(unique("Regional"), "admin");
  await owner.dispose();
  const id = await board([
    {
      id: "p",
      type: "table",
      targets: [target(odd, "SELECT day, name FROM kinds ORDER BY day")],
      options: { footer: { show: true, over: "all", numbers: "none", columns: [{ column: "When", calc: "last" }] } },
      fieldConfig: {
        defaults: {},
        overrides: [{ matcher: { type: "name", value: "day" }, properties: { displayName: "When" } }],
      },
    },
  ]);
  const page = await pageAs(member.email, member.password);
  const set = await page.request.patch("/api/me/preferences", {
    data: { regionalFormat: "iso" },
    headers: { origin: new URL(page.url()).origin },
  });
  expect(set.status(), await set.text()).toBe(200);
  await page.goto(`/dashboards/${id}`);
  const cell = page.locator("tbody tr").filter({ hasText: "gamma" }).locator("td").first();
  await expect(cell).toContainText("2027-05-03");
  const foot = page.locator("tfoot td, tfoot th").first();
  await expect(foot).toContainText("2027-05-03");
});

test("PANELS-14 the CSV file holds the rows and names the table shows", async ({ page }) => {
  const id = await board([
    {
      id: "p",
      type: "table",
      targets: [target(odd, "SELECT day, name, big, neg, flag, note FROM kinds ORDER BY day")],
      transformations: [
        { id: "a", type: "sort", frame: "A", by: [{ field: "big", desc: true }] },
        { id: "b", type: "limit", frame: "A", count: 2, from: "first" },
      ],
    },
  ]);
  await signInOwner(page);
  await page.goto(`/dashboards/${id}`);
  const rows = page.locator("tbody tr.vt__row");
  await expect(rows).toHaveCount(2);
  const shown = await rows.evaluateAll((all) =>
    all.map((r) => [...r.querySelectorAll("td")].map((c) => c.textContent?.trim())),
  );
  const card = page.getByRole("article", { name: "p", exact: true });
  await card.getByRole("heading", { level: 2 }).first().hover();
  await card.getByRole("button", { name: t("dashboards.panel.menuNamed", { title: "p" }) }).click();
  await page.getByRole("menuitem", { name: t("analysis.export.buttonNamed", { title: "p" }) }).click();
  const dialog = page.getByRole("dialog", { name: t("analysis.export.title") });
  await dialog.getByRole("radio", { name: t("analysis.export.format.csv") }).check();
  const download = page.waitForEvent("download");
  await dialog.getByRole("button", { name: t("analysis.export.submit"), exact: true }).click();
  const file = await readFile(await (await download).path(), "utf8");
  console.log("HUNT csv", JSON.stringify({ shown, file }));
  const lines = file.replace(/^\uFEFF/, "").trim().split(/\r?\n/);
  expect(lines.length).toBe(3);
  expect(lines[1]).toContain("gamma");
  expect(lines[2]).toContain("alpha");
});

test.describe("clock change", () => {
  test.use({ timezoneId: "Europe/Berlin" });
  test("PANELS-15 day ticks stand at midnight on both sides of the clock change", async ({
    page,
  }) => {
    const owner = await Api.owner();
    const ids: string[] = [];
    for (const [from, to] of [
      ["2026-03-26T00:00:00+01:00", "2026-04-01T00:00:00+02:00"],
      ["2026-10-22T00:00:00+02:00", "2026-10-28T00:00:00+01:00"],
      ["2026-03-29T00:00:00+01:00", "2026-03-29T09:00:00+02:00"],
      ["2026-10-25T00:00:00+02:00", "2026-10-25T09:00:00+01:00"],
    ] as const) {
      const [a, b] = [Date.parse(from), Date.parse(to)];
      const at = (ms: number) => new Date(ms).toISOString().slice(0, 19).replace("T", " ");
      ids.push(
        await owner.createDashboard({
          schemaVersion: 2,
          title: unique("Clock"),
          timeRange: { from: new Date(a).toISOString(), to: new Date(b).toISOString() },
          variables: [],
          panels: [
            {
              id: "p",
              type: "state-timeline",
              title: "p",
              grid: { x: 0, y: 0, w: 24, h: 8 },
              targets: [
                target(
                  odd,
                  `SELECT datetime('${at(a + HOUR)}') AS time, 'ok' AS state UNION ALL SELECT datetime('${at(b - HOUR)}'), 'down'`,
                ),
              ],
            },
          ],
        }),
      );
    }
    await owner.dispose();
    await signInOwner(page);
    for (const [i, id] of ids.entries()) {
      await page.goto(`/dashboards/${id}`);
      await page.waitForTimeout(2_000);
      const labels = await page.locator(".state__axis text").allTextContents();
      console.log(`HUNT clock ${i}`, JSON.stringify(labels), await page.locator("article").innerText());
      expect.soft(labels.length, `board ${i} has an axis`).toBeGreaterThan(1);
      if (i < 2) {
        expect.soft(labels.filter((l) => /11:00|1:00|23:00/.test(l)), `board ${i}`).toEqual([]);
      }
    }
  });
});

const stepsTab = async (page: Page) => {
  await page.getByRole("tab", { name: new RegExp(t("analysis.steps.title")) }).click();
  return page.getByRole("tabpanel");
};

test("PANELS-16 steps with an error in the middle: later ones wait, removing it runs them", async ({
  page,
}) => {
  const id = await board([
    {
      id: "p",
      type: "table",
      targets: [target(odd, "SELECT * FROM waves ORDER BY ts")],
      transformations: [
        { id: "a", type: "limit", frame: "A", count: 10, from: "first" },
        { id: "b", type: "sort", frame: "A", by: [{ field: "nosuch" }] },
        { id: "c", type: "limit", frame: "A", count: 4, from: "first" },
      ],
    },
  ]);
  await signInOwner(page);
  await openEditor(page, id, "p");
  const tab = await stepsTab(page);
  const step = (n: number) => tab.getByRole("listitem", { name: t("analysis.steps.number", { n }), exact: true });
  await expect(step(3)).toContainText(t("analysis.steps.status.notRun"));
  await step(2).getByRole("button", { name: t("analysis.steps.removeNamed", { n: 2 }) }).click();
  await expect(step(2)).toContainText(t("analysis.steps.status.rows", { rows: 4, fields: 3 }));
  const rows = page.locator(".panel-editor__preview tbody tr.vt__row");
  await expect(rows).toHaveCount(4);
  await step(2).getByRole("button", { name: t("analysis.steps.up", { n: 2 }) }).click();
  await expect(step(1).getByLabel(t("analysis.limit.count"), { exact: true })).toHaveValue("4");
  await expect(step(2)).toContainText(t("analysis.steps.status.rows", { rows: 4, fields: 3 }));
});

test("PANELS-17 percentiles written as 90,99 are two percentiles", async ({ page }) => {
  const id = await board([
    {
      id: "p",
      type: "table",
      targets: [target(odd, "SELECT a, b FROM waves")],
      transformations: [{ id: "a", type: "reduce", frame: "A", fields: ["a"], stats: ["mean", "percentile"], percentiles: [50] }],
    },
  ]);
  await signInOwner(page);
  await openEditor(page, id, "p");
  const tab = await stepsTab(page);
  const field = tab.getByLabel(t("analysis.field.percentiles"), { exact: true });
  await expect(field).toBeVisible();
  await typeOver(page, field, "90,99");
  await page.waitForTimeout(500);
  const text = await page.locator(".panel-editor__preview").innerText();
  console.log("HUNT percentiles", text);
  expect(text, "p90 and p99 asked for").not.toContain("90.99");
});

test("PANELS-18 a map places the documents that have coordinates though the first has none", async ({
  page,
}) => {
  const hosts = serviceAddress("KALZIT_E2E_MONGODB");
  const owner = await Api.owner();
  const mongo = await owner.createSource(
    unique("Orte"),
    "mongodb",
    { hosts, database: MONGO_FIXTURE.database, user: MONGO_FIXTURE.user },
    { password: MONGO_FIXTURE.password },
  );
  await owner.dispose();
  const docs = (first: string) => ({
    refId: "A",
    datasourceId: mongo,
    query: {
      collection: "orders",
      pipeline: `[{"$sort":{"number":1}},{"$limit":4},{"$project":{"_id":0,"number":1,"lat":{"$cond":[{"$eq":["$number","${first}"]},"$$REMOVE",50]},"lon":{"$cond":[{"$eq":["$number","${first}"]},"$$REMOVE",10]}}}]`,
    },
  });
  const id = await board([
    { id: "last", type: "map", targets: [docs("A-1003")] },
    { id: "first", type: "map", targets: [docs("A-1000")] },
  ]);
  await signInOwner(page);
  await page.goto(`/dashboards/${id}`);
  const status = (name: string) => page.getByRole("article", { name, exact: true });
  // Control: the document without a place is the last one.
  await expect(status("last")).toContainText(t("map.status.rows", { shown: 3, total: 4 }));
  await expect(status("first")).toContainText(t("map.status.rows", { shown: 3, total: 4 }));
});
void OWNER;
