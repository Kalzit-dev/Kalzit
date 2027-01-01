import type { Locator, Page } from "@playwright/test";
import { Api, unique } from "./support/api";
import { t } from "./support/i18n";
import { expect, signInOwner, test } from "./support/test";

/**
 * Options and steps of the panel editor: the number typed is the number stored, whatever the keys
 * on the way to it say, and a field never shows another number than the one that counts
 * (docs/quality/ui/bughunt-092.md, PANELS-1 to 4, 10 to 12 and 17).
 */

test.use({ viewport: { width: 1600, height: 1000 } });

interface Stored {
  options: Record<string, unknown>;
  fieldConfig: { defaults?: Record<string, unknown> };
}

const pane = (page: Page) => page.locator(".options-pane__list");
const option = (page: Page, key: string) => pane(page).getByLabel(t(key), { exact: true });
const sql = (text: string) => ({ query: { sql: text } });

async function dashboard(
  sourceId: string,
  panel: Record<string, unknown> & { query: unknown },
): Promise<string> {
  const { query, ...rest } = panel;
  const owner = await Api.owner();
  const id = await owner.createDashboard({
    schemaVersion: 2,
    title: unique("Optionen"),
    timeRange: { from: "now-6h", to: "now" },
    variables: [],
    panels: [
      {
        id: "p",
        title: "p",
        grid: { x: 0, y: 0, w: 12, h: 8 },
        targets: [{ refId: "A", datasourceId: sourceId, query }],
        ...rest,
      },
    ],
  });
  await owner.dispose();
  return id;
}

async function openEditor(page: Page, id: string, search = ""): Promise<void> {
  await signInOwner(page);
  await page.goto(`/dashboards/${id}/panels/p/edit${search}`);
  await expect(page.locator(".panel-editor__preview")).toBeVisible();
  await expect(pane(page)).toBeVisible();
  // Every group and section open, so a test reaches its field at once.
  await pane(page).evaluate((root) => {
    for (const toggle of root.querySelectorAll<HTMLElement>(
      '.disclosure-section__toggle[aria-expanded="false"]',
    )) {
      toggle.click();
    }
  });
  await expect(
    pane(page).locator('.disclosure-section__toggle[aria-expanded="false"]'),
  ).toHaveCount(0);
  await pane(page).evaluate((root) => {
    for (const details of root.querySelectorAll("details")) details.open = true;
  });
}

async function typeOver(page: Page, field: Locator, text: string): Promise<void> {
  await field.click();
  await page.keyboard.press("ControlOrMeta+A");
  await field.pressSequentially(text);
}

/** Saves the dashboard from the editor and reads back what the server stored of the panel. */
async function save(page: Page, id: string): Promise<Stored> {
  await page.getByRole("button", { name: t("dashboards.editor.saveDashboard") }).click();
  const dialog = page.getByRole("dialog", { name: t("dashboards.save.title") });
  await dialog.getByRole("button", { name: t("dashboards.save.submit"), exact: true }).click();
  await expect(dialog).toBeHidden();
  return stored(id);
}

async function stored(id: string): Promise<Stored> {
  const owner = await Api.owner();
  const answer = await owner.context.get(`/api/orgs/${owner.orgId}/dashboards/${id}`);
  const body = (await answer.json()) as { model: { panels: Stored[] } };
  await owner.dispose();
  const [panel] = body.model.panels;
  if (panel === undefined) throw new Error("the panel is not stored");
  return panel;
}

function steps(panel: Stored): string[] {
  const thresholds = panel.fieldConfig.defaults?.thresholds as {
    steps: { value: number | null; tone: string }[];
  };
  return thresholds.steps.map((step) => `${step.value} ${step.tone}`);
}

const thresholds = (...list: [number | null, string][]) => ({
  defaults: {
    thresholds: { mode: "absolute", steps: list.map(([value, tone]) => ({ value, tone })) },
  },
  overrides: [],
});

test("a threshold typed past another one keeps the others (PANELS-1)", async ({ page, world }) => {
  const id = await dashboard(world.sourceId, {
    type: "stat",
    ...sql("SELECT 60 AS value"),
    fieldConfig: thresholds([null, "ok"], [50, "warn"], [80, "critical"]),
  });
  await openEditor(page, id);
  const from = option(page, "panels.thresholds.from");
  await expect(from).toHaveCount(2);
  await typeOver(page, from.nth(1), "120");
  await pane(page)
    .getByRole("button", { name: t("panels.thresholds.addStep"), exact: true })
    .click();
  await typeOver(page, from.nth(2), "70");
  expect(steps(await save(page, id))).toEqual(["null ok", "50 warn", "70 warn", "120 critical"]);
});

test("the field of an override's option is empty after its reset (PANELS-2)", async ({
  page,
  world,
}) => {
  const id = await dashboard(world.sourceId, {
    type: "stat",
    ...sql("SELECT 60.123456 AS value"),
    fieldConfig: {
      defaults: {},
      overrides: [{ matcher: { type: "name", value: "value" }, properties: { decimals: 3 } }],
    },
  });
  await openEditor(page, id);
  const decimals = option(page, "panels.decimals").last();
  await expect(decimals).toHaveValue("3");
  await pane(page)
    .getByRole("button", {
      name: t("panels.overrides.resetNamed", { option: t("panels.option.decimals") }),
    })
    .click();
  await expect(decimals).toHaveValue("");
});

test("a number above the maximum becomes the maximum, with a word (PANELS-3)", async ({
  page,
  world,
}) => {
  const id = await dashboard(world.sourceId, {
    type: "table",
    ...sql("SELECT amount FROM sales"),
    options: { pagination: true, pageSize: 20 },
  });
  await openEditor(page, id);
  const size = option(page, "panels.table.pageSize");
  await typeOver(page, size, "2000");
  await expect(size).toHaveAttribute("aria-invalid", "true");
  await expect(pane(page).getByText("Allowed: 5 to 1,000", { exact: true })).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(size).toHaveValue("1000");
  expect((await save(page, id)).options.pageSize).toBe(1000);
});

test("typing the largest point size leaves the smallest alone (PANELS-4)", async ({
  page,
  world,
}) => {
  const id = await dashboard(world.sourceId, {
    type: "xy",
    ...sql("SELECT amount AS a, amount * 2 AS b FROM sales"),
    options: {},
  });
  await openEditor(page, id);
  await expect(option(page, "panels.xy.sizeMin")).toHaveValue("3");
  await typeOver(page, option(page, "panels.xy.sizeMax"), "12");
  await expect(option(page, "panels.xy.sizeMin")).toHaveValue("3");
  expect((await save(page, id)).options).toMatchObject({ sizeMin: 3, sizeMax: 12 });
});

test("Ctrl+S stores a size that waits for its field to be left", async ({ page, world }) => {
  const id = await dashboard(world.sourceId, {
    type: "xy",
    ...sql("SELECT amount AS a, amount * 2 AS b FROM sales"),
    options: {},
  });
  await openEditor(page, id, "?origin=view");
  await typeOver(page, option(page, "panels.xy.sizeMax"), "2");
  await page.keyboard.press("ControlOrMeta+s");
  await expect(page).toHaveURL(new RegExp(`/dashboards/${id}(\\?|$)`));
  expect((await stored(id)).options).toMatchObject({ sizeMin: 2, sizeMax: 2 });
});

test("the wheel over a number field scrolls the options and keeps the number", async ({
  page,
  world,
}) => {
  const id = await dashboard(world.sourceId, {
    type: "xy",
    ...sql("SELECT amount AS a, amount * 2 AS b FROM sales"),
    options: {},
  });
  await openEditor(page, id);
  const size = option(page, "panels.xy.sizeMin");
  await size.click();
  const top = async () => (await size.boundingBox())?.y ?? 0;
  const before = await top();
  await page.mouse.wheel(0, 60);
  await expect.poll(top).toBeLessThan(before);
  await expect(size).toHaveValue("3");
  await expect(size).toBeFocused();
  await expect(size).toBeEditable();
});

test("steps take a number typed after the old one was deleted, and a list with commas (PANELS-10, 17)", async ({
  page,
  world,
}) => {
  const id = await dashboard(world.sourceId, {
    type: "table",
    ...sql("SELECT amount FROM sales"),
    transformations: [
      { id: "l", type: "limit", frame: "A", count: 10, from: "first" },
      {
        id: "r",
        type: "reduce",
        frame: "A",
        fields: ["amount"],
        stats: ["mean", "percentile"],
        percentiles: [50],
      },
    ],
  });
  await openEditor(page, id);
  await page.getByRole("tab", { name: new RegExp(t("analysis.steps.title")) }).click();
  const tab = page.getByRole("tabpanel");
  const count = tab.getByLabel(t("analysis.limit.count"), { exact: true }).first();
  await expect(count).toHaveValue("10");
  await count.click();
  for (const key of ["End", "Backspace", "Backspace"]) await page.keyboard.press(key);
  await page.keyboard.type("25");
  await expect(count).toHaveValue("25");

  await typeOver(page, tab.getByLabel(t("analysis.field.percentiles"), { exact: true }), "90,99");
  const preview = page.locator(".panel-editor__preview");
  await expect(preview).toContainText("99");
  await expect(preview).not.toContainText("90.99");
});

test("a date unit shows on a time column (PANELS-11)", async ({ page, world }) => {
  const id = await dashboard(world.sourceId, {
    type: "table",
    ...sql("SELECT ts AS day, amount FROM sales ORDER BY ts LIMIT 1"),
    fieldConfig: {
      defaults: {},
      overrides: [{ matcher: { type: "name", value: "day" }, properties: { unit: "dateIso" } }],
    },
  });
  await signInOwner(page);
  await page.goto(`/dashboards/${id}`);
  await expect(page.locator("tbody tr.vt__row td").first()).toHaveText(
    /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/,
  );
});

test("a moved map layer takes its sizes along in the form (PANELS-12)", async ({ page, world }) => {
  const layer = (sizeFrom: number, sizeTo: number) => ({
    kind: "points",
    place: "coords",
    latField: "lat",
    lonField: "lon",
    valueField: "v",
    sizeFrom,
    sizeTo,
  });
  const id = await dashboard(world.sourceId, {
    type: "map",
    ...sql("SELECT 53.5 AS lat, 10.0 AS lon, 3 AS v UNION ALL SELECT 48.1, 11.5, 9"),
    options: { layers: [layer(4, 10), layer(12, 28)] },
  });
  await openEditor(page, id);
  const to = option(page, "map.editor.sizeTo");
  await expect(to).toHaveCount(2);
  await expect(to.first()).toHaveValue("10");
  await pane(page)
    .getByRole("button", { name: t("map.editor.down"), exact: true })
    .first()
    .click();
  await expect(to.first()).toHaveValue("28");
  await expect(to.last()).toHaveValue("10");
});
