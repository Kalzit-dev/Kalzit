import { OWNER, OWNER_DE } from "../support/api";
import { t } from "../support/i18n";
import { expect, signInOwner, test } from "../support/test";
import {
  board,
  oddSource,
  openEditor,
  pane,
  preview,
  readout,
  saveFromEditor,
  stored,
  target,
  typeOver,
} from "./panels-support";

let odd = "";
test.beforeAll(async () => {
  odd = await oddSource();
});
test.use({ viewport: { width: 1600, height: 1000 }, sentinels: false });

const label = (key: string) => ({ name: t(key), exact: true });

test("PANELS-1 a threshold typed over a new step keeps the other steps", async ({ page }) => {
  const id = await board([
    {
      id: "p",
      type: "stat",
      targets: [target(odd, "SELECT 60 AS value")],
      fieldConfig: {
        defaults: {
          thresholds: {
            mode: "absolute",
            steps: [
              { value: null, tone: "ok" },
              { value: 80, tone: "critical" },
            ],
          },
        },
        overrides: [],
      },
    },
  ]);
  await signInOwner(page);
  await openEditor(page, id, "p");
  const from = pane(page).getByLabel(t("panels.thresholds.from"), { exact: true });
  await expect(from).toHaveCount(1);
  await expect(from.first()).toHaveValue("80");
  await pane(page).getByRole("button", label("panels.thresholds.addStep")).click();
  await expect(from).toHaveCount(2);
  await typeOver(page, from.nth(1), "50");
  const shown = await from.evaluateAll((els) => els.map((e) => Number((e as HTMLInputElement).value)));
  await saveFromEditor(page);
  const model = await stored(id, "p");
  const steps = (model.fieldConfig.defaults?.thresholds as { steps: { value: number | null }[] }).steps;
  expect(
    steps.map((s) => s.value),
    `typed 50 for a new step next to 80; the form shows ${shown.join(" and ")}`,
  ).toEqual([null, 50, 80]);
});

test("PANELS-1b editing one of three thresholds changes only that one", async ({ page }) => {
  const id = await board([
    {
      id: "p",
      type: "stat",
      targets: [target(odd, "SELECT 60 AS value")],
      fieldConfig: {
        defaults: {
          thresholds: {
            mode: "absolute",
            steps: [
              { value: null, tone: "ok" },
              { value: 50, tone: "warn" },
              { value: 80, tone: "critical" },
            ],
          },
        },
        overrides: [],
      },
    },
  ]);
  await signInOwner(page);
  await openEditor(page, id, "p");
  const from = pane(page).getByLabel(t("panels.thresholds.from"), { exact: true });
  await expect(from).toHaveCount(2);
  await typeOver(page, from.nth(1), "120");
  await saveFromEditor(page);
  const model = await stored(id, "p");
  const steps = (
    model.fieldConfig.defaults?.thresholds as { steps: { value: number | null; tone: string }[] }
  ).steps;
  expect(
    steps.map((s) => `${s.value} ${s.tone}`),
    "typed 120 over the critical step's 80",
  ).toEqual(["null ok", "50 warn", "120 critical"]);
});

test("PANELS-2 resetting an override's option empties its field", async ({ page }) => {
  const id = await board([
    {
      id: "p",
      type: "stat",
      targets: [target(odd, "SELECT 60.123456 AS value")],
      fieldConfig: {
        defaults: {},
        overrides: [{ matcher: { type: "name", value: "value" }, properties: { decimals: 3 } }],
      },
    },
  ]);
  await signInOwner(page);
  await openEditor(page, id, "p");
  await expect(preview(page).getByText("60.123", { exact: true }).first()).toBeVisible();
  const decimals = pane(page).getByLabel(t("panels.decimals"), { exact: true }).last();
  await expect(decimals).toHaveValue("3");
  await pane(page)
    .getByRole("button", {
      name: t("panels.overrides.resetNamed", { option: t("panels.option.decimals") }),
    })
    .click();
  await expect(preview(page).getByText("60.123", { exact: true })).toHaveCount(0);
  await expect(decimals, "the option was reset, its field still shows 3").toHaveValue("");
});

test("PANELS-3 a number above the maximum is not stored as its first digits", async ({ page }) => {
  const id = await board([
    { id: "p", type: "stat", targets: [target(odd, "SELECT 60.123456 AS value")] },
  ]);
  await signInOwner(page);
  await openEditor(page, id, "p");
  const decimals = pane(page).getByLabel(t("panels.decimals"), { exact: true }).first();
  await typeOver(page, decimals, "15");
  await page.keyboard.press("Tab");
  const shown = await decimals.inputValue();
  const flagged = await decimals.getAttribute("aria-invalid");
  await saveFromEditor(page);
  const model = await stored(id, "p");
  expect(
    String(model.fieldConfig.defaults?.decimals ?? ""),
    `the field shows ${shown} (marked wrong: ${flagged ?? "no"})`,
  ).toBe(shown);
});

test("PANELS-3b the table's rows per page above the maximum", async ({ page }) => {
  const id = await board([
    {
      id: "p",
      type: "table",
      targets: [target(odd, "SELECT * FROM waves")],
      options: { pagination: true, pageSize: 20 },
    },
  ]);
  await signInOwner(page);
  await openEditor(page, id, "p");
  const size = pane(page).getByLabel(t("panels.table.pageSize"), { exact: true });
  await expect(size).toBeVisible();
  const max = Number(await size.getAttribute("max"));
  const typed = String(max * 2);
  await typeOver(page, size, typed);
  await page.keyboard.press("Tab");
  const shown = await size.inputValue();
  await saveFromEditor(page);
  const model = await stored(id, "p");
  expect(String(model.options.pageSize), `maximum ${max}, the field shows ${shown}`).toBe(shown);
});

test("PANELS-4 the largest point size leaves the smallest alone", async ({ page }) => {
  const id = await board([
    { id: "p", type: "xy", targets: [target(odd, "SELECT a, b FROM waves")], options: {} },
  ]);
  await signInOwner(page);
  await openEditor(page, id, "p");
  const min = pane(page).getByLabel(t("panels.xy.sizeMin"), { exact: true });
  const max = pane(page).getByLabel(t("panels.xy.sizeMax"), { exact: true });
  await expect(min).toHaveValue("3");
  await typeOver(page, max, "12");
  const shown = [await min.inputValue(), await max.inputValue()];
  await saveFromEditor(page);
  const { options } = await stored(id, "p");
  expect(
    { min: options.sizeMin, max: options.sizeMax },
    `the form shows ${shown.join(" to ")}`,
  ).toEqual({ min: 3, max: 12 });
});

test("PANELS-5 a time series over rows in falling time order reads out like the rising one", async ({
  page,
}) => {
  const LAST = { legend: { mode: "table", placement: "bottom", values: ["last"] } };
  const q = (order: string) => `SELECT ts AS time, a FROM waves ORDER BY ts ${order}`;
  const id = await board([
    { id: "asc", type: "timeseries", options: LAST, targets: [target(odd, q("ASC"))] },
    { id: "desc", type: "timeseries", options: LAST, targets: [target(odd, q("DESC"))] },
  ]);
  await signInOwner(page);
  await page.goto(`/dashboards/${id}`);
  const keys: Record<string, string[]> = {};
  const pointer: Record<string, string[]> = {};
  for (const name of ["asc", "desc"]) {
    const chart = page.getByRole("group", { name, exact: true });
    await expect(chart.locator("canvas").first()).toBeVisible({ timeout: 20_000 });
    await page.waitForTimeout(500);
    const box = await chart.boundingBox();
    if (box === null) throw new Error("no chart");
    pointer[name] = [];
    for (const share of [0.35, 0.6]) {
      await page.mouse.move(box.x + box.width * share, box.y + box.height * 0.8);
      const tip = page.locator(".ts__tooltip").filter({ visible: true });
      await expect(tip).toHaveCount(1);
      await expect(tip).toBeVisible();
      await page.waitForTimeout(150);
      pointer[name].push((await tip.locator(".ts__tooltip-value").first().innerText()).trim());
    }
    await page.mouse.move(5, 5);
    await expect(page.locator(".ts__tooltip").filter({ visible: true })).toHaveCount(0);
    const value = async () =>
      /a: (\S+)/.exec((await chart.getByRole("status").textContent()) ?? "")?.[1] ?? "";
    await chart.focus();
    await page.keyboard.press("Home");
    await page.waitForTimeout(100);
    const first = await value();
    await page.keyboard.press("End");
    await page.waitForTimeout(100);
    keys[name] = [first, await value()];
  }
  console.log("HUNT desc", JSON.stringify({ keys, pointer }));
  expect(keys.asc, "the rising one runs from 10 to 69").toEqual(["10", "69"]);
  const legends = await page.locator(".viz-legend__table tbody td").allTextContents();
  console.log("HUNT legend last", JSON.stringify(legends));
  expect.soft(legends[1], "Last in the legend").toBe(legends[0]);
  expect.soft(pointer.desc, "tooltip at the same two places").toEqual(pointer.asc);
  expect(keys.desc, "first and last value read out").toEqual(keys.asc);
});

for (const [lang, typed] of [
  ["en", "en-US"],
  ["de", "de-DE"],
] as const) {
  test(`PANELS-6 a column filter finds the text the cell shows (${lang})`, async ({ pageAs }) => {
    const id = await board([
      {
        id: "p",
        type: "table",
        targets: [target(odd, "SELECT day, name, big FROM kinds ORDER BY day")],
        options: { columnFilters: true },
      },
    ]);
    const who = lang === "de" ? OWNER_DE : OWNER;
    const page = await pageAs(who.email, who.password, {
      locale: typed,
      viewport: { width: 1600, height: 1000 },
    });
    await page.goto(`/dashboards/${id}`);
    const rows = page.locator("tbody tr.vt__row");
    await expect(rows).toHaveCount(3);
    const cells = await rows.first().locator("td").allTextContents();
    console.log("HUNT cells", typed, JSON.stringify(cells));
    const filter = (column: string) =>
      page.getByLabel(t("panels.table.filterColumn", { column }, lang), { exact: true });
    // Control: the name column filters.
    await filter("name").fill("alpha");
    await expect(rows.filter({ hasText: "alpha" })).toHaveCount(1);
    await expect(rows.filter({ hasText: "beta" })).toHaveCount(0);
    await filter("name").fill("");
    await expect(rows).toHaveCount(3);
    for (const [column, index] of [
      ["day", 0],
      ["big", 2],
    ] as const) {
      const text = (cells[index] ?? "").trim();
      await filter(column).fill(text);
      await page.waitForTimeout(400);
      expect
        .soft(
          await rows.filter({ hasText: "alpha" }).count(),
          `the cell shows "${text}"; the same text in the filter of ${column} finds its row`,
        )
        .toBe(1);
      await filter(column).fill("");
      await expect(rows).toHaveCount(3);
    }
  });
}

test("PANELS-7 a histogram with bucket size 0.1 counts each value in its bucket", async ({
  page,
}) => {
  const id = await board([
    {
      id: "p",
      type: "histogram",
      targets: [target(odd, "SELECT v FROM tenths")],
      options: { bucketSize: 0.1 },
    },
  ]);
  await signInOwner(page);
  await page.goto(`/dashboards/${id}`);
  const lines = await readout(page, page.getByRole("group", { name: "p", exact: true }));
  console.log("HUNT histogram", JSON.stringify(lines));
  // 0.1 0.2 0.3 0.3 0.4 0.5 0.6 0.6 0.6 0.7
  const counts = lines.map((l) => Number(/(\d+)\s*$/.exec(l)?.[1]));
  expect(counts.reduce((a, b) => a + b, 0), "ten values").toBe(10);
  expect(counts, lines.join(" | ")).toEqual([1, 1, 2, 1, 1, 3, 1]);
});

test("PANELS-8 a time series of very large, close numbers does not freeze the page", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const id = await board([
    { id: "ok", type: "timeseries", targets: [target(odd, "SELECT ts AS time, a FROM waves ORDER BY ts")] },
    { id: "p", type: "timeseries", targets: [target(odd, "SELECT ts AS time, v FROM nanos ORDER BY ts")] },
  ]);
  await signInOwner(page);
  let crashed = false;
  page.on("crash", () => {
    crashed = true;
  });
  await page.goto(`/dashboards/${id}`, { waitUntil: "commit" });
  await page.waitForTimeout(8_000);
  const alive = await Promise.race([
    page.evaluate(() => document.querySelectorAll("article").length).catch(() => -1),
    new Promise<number>((done) => setTimeout(() => done(-2), 15_000)),
  ]);
  expect({ crashed, alive }, "-2: the page did not answer within 15 s").toEqual({
    crashed: false,
    alive: 2,
  });
});

test("PANELS-8c 0.3 and 0.1 + 0.2 in one time series do not freeze the page", async ({ page }) => {
  test.setTimeout(60_000);
  const id = await board([
    { id: "p", type: "timeseries", targets: [target(odd, "SELECT ts AS time, v FROM noise ORDER BY ts")] },
  ]);
  await signInOwner(page);
  await page.goto(`/dashboards/${id}`, { waitUntil: "commit" });
  await page.waitForTimeout(8_000);
  const alive = await Promise.race([
    page.evaluate(() => document.querySelectorAll("article").length).catch(() => -1),
    new Promise<number>((done) => setTimeout(() => done(-2), 15_000)),
  ]);
  expect(alive, "-2: the page did not answer within 15 s, -1: it crashed").toBe(1);
});

for (const type of ["xy", "bar"] as const) {
  test(`PANELS-8b very large, close numbers in the ${type} chart do not freeze the page`, async ({
    page,
  }) => {
    test.setTimeout(60_000);
    const sql =
      type === "xy"
        ? "SELECT rowid AS n, v FROM nanos"
        : "SELECT rowid || '' AS name, v FROM nanos";
    const id = await board([
      { id: "p", type, targets: [target(odd, sql)] },
    ]);
    await signInOwner(page);
    await page.goto(`/dashboards/${id}`, { waitUntil: "commit" });
    await page.waitForTimeout(8_000);
    const alive = await Promise.race([
      page.evaluate(() => document.querySelectorAll("article").length).catch(() => -1),
      new Promise<number>((done) => setTimeout(() => done(-2), 15_000)),
    ]);
    expect(alive, "-2: the page did not answer within 15 s, -1: it crashed").toBe(1);
  });
}

test("PANELS-9 a very small number is not shown as 0", async ({ page }) => {
  const id = await board([
    { id: "p", type: "table", targets: [target(odd, "SELECT name, small FROM kinds ORDER BY name")] },
    { id: "s", type: "stat", targets: [target(odd, "SELECT 0.0000001 AS small")] },
  ]);
  await signInOwner(page);
  await page.goto(`/dashboards/${id}`);
  const cells = page.locator("tbody tr").filter({ hasText: "alpha" }).locator("td");
  await expect(cells.first()).toHaveText("alpha");
  const stat = page.locator(".stat__value").first();
  await expect(stat).toBeVisible();
  expect.soft((await stat.textContent())?.trim(), "0.0000001 as a stat").not.toBe("0");
  expect((await cells.nth(1).textContent())?.trim(), "0.0000001 in a table").not.toBe("0");
});

test("PANELS-10 clearing a step's number and typing a new one gives the new one", async ({
  page,
}) => {
  const id = await board([
    {
      id: "p",
      type: "table",
      targets: [target(odd, "SELECT * FROM waves")],
      transformations: [{ id: "l", type: "limit", frame: "A", count: 10, from: "first" }],
    },
  ]);
  await signInOwner(page);
  await openEditor(page, id, "p");
  await page.getByRole("tab", { name: new RegExp(t("analysis.steps.title")) }).click();
  const count = page.getByRole("tabpanel").getByLabel(t("analysis.limit.count"), { exact: true }).first();
  await expect(count).toHaveValue("10");
  await count.click();
  await page.keyboard.press("End");
  await page.keyboard.press("Backspace");
  await page.keyboard.press("Backspace");
  await page.keyboard.type("25", { delay: 40 });
  await expect(count, "10 deleted with Backspace, then 25 typed").toHaveValue("25");
});

test("PANELS-11 an override's date unit shows on a time column", async ({ page }) => {
  const id = await board([
    {
      id: "p",
      type: "table",
      targets: [target(odd, "SELECT day, name FROM kinds ORDER BY day")],
      fieldConfig: {
        defaults: {},
        overrides: [{ matcher: { type: "name", value: "day" }, properties: { unit: "dateIso" } }],
      },
    },
  ]);
  await signInOwner(page);
  await page.goto(`/dashboards/${id}`);
  await expect(page.locator("tbody tr.vt__row").first().locator("td").first()).toContainText("2026-03-01");
});

test("PANELS-19 a numbered list with blank lines between its points counts on", async ({ page }) => {
  const id = await board([
    {
      id: "p",
      type: "text",
      targets: [],
      options: { mode: "markdown", content: "1. one\n\n2. two\n\n3. three" },
    },
  ]);
  await signInOwner(page);
  await page.goto(`/dashboards/${id}`);
  const text = page.locator(".text-panel");
  await expect(text.locator("li")).toHaveCount(3);
  const numbers = await text.locator("li").evaluateAll((all) =>
    all.map((li) => {
      const list = li.parentElement as HTMLOListElement;
      return list.start + [...list.children].indexOf(li);
    }),
  );
  expect(numbers, "the numbers shown").toEqual([1, 2, 3]);
});
