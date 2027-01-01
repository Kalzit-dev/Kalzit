import type { Page } from "@playwright/test";
import { Api, unique } from "./support/api";
import { t } from "./support/i18n";
import { enableSwitches } from "./support/switches";
import { expect, signInOwner, test } from "./support/test";
import { panelAction, startEditing } from "./support/ui";

/**
 * The chart picker of the panel editor (board ChartPicker09): pictures from the panel's own
 * result without a further query, types that do not fit with their reason and the step that
 * helps, the keyboard, the address and the phone sheet.
 */

const SALES =
  "SELECT ts AS time, amount FROM sales WHERE region = 'Nord' AND $__timeFilter(ts) ORDER BY ts";
const REGIONS = "SELECT region FROM sales";

async function dashboardWith(sourceId: string, sql: string, type = "timeseries"): Promise<string> {
  const owner = await Api.owner();
  try {
    return await owner.createDashboard({
      schemaVersion: 1,
      title: unique("Chart picker"),
      timeRange: { from: "now-6h", to: "now" },
      variables: [],
      panels: [
        {
          id: "p",
          type,
          title: "Sales",
          grid: { x: 0, y: 0, w: 12, h: 8 },
          targets: [{ refId: "A", datasourceId: sourceId, query: { sql } }],
        },
      ],
    });
  } finally {
    await owner.dispose();
  }
}

const picker = (page: Page) => page.locator(".chart-picker");
const tile = (page: Page, name: string) => picker(page).getByRole("radio", { name, exact: true });

test.beforeEach(async ({ page }) => {
  await enableSwitches(page, "chart_picker");
});

test("shows the types with the panel's own data and asks the source nothing for it", {
  tag: "@smoke",
}, async ({ page, world }) => {
  const id = await dashboardWith(world.sourceId, SALES);
  await signInOwner(page);
  await page.goto(`/dashboards/${id}/panels/p/edit`);
  await expect(page.locator(".panel-editor__preview canvas").first()).toBeVisible();
  const runs: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST") runs.push(request.url());
  });
  const change = page.getByRole("button", {
    name: t("dashboards.editor.pickerChange"),
    exact: true,
  });
  await change.click();
  await expect(tile(page, t("dashboards.panels.timeseries"))).toBeChecked();
  await expect(picker(page).locator("[data-live]").first()).toBeVisible();
  await picker(page)
    .getByRole("radio", { name: t("picker.view.all") })
    .click();
  await expect(tile(page, t("panels.type.histogram"))).toBeVisible();
  await expect(tile(page, t("panels.type.histogram"))).toBeEnabled();
  expect(runs).toEqual([]);

  // A click applies at once, and the picker stays open; "Done" closes it.
  await tile(page, t("panels.type.histogram")).click();
  await expect(tile(page, t("panels.type.histogram"))).toBeChecked();
  await expect(page.locator(".chart-choice__name")).toHaveText(t("panels.type.histogram"));
  await page.getByRole("button", { name: t("dashboards.editor.pickerDone"), exact: true }).click();
  await expect(picker(page)).toHaveCount(0);
  await expect(change).toBeFocused();
});

test("a type that does not fit says why, is reached but not chosen, and offers its step", async ({
  page,
  world,
}) => {
  const id = await dashboardWith(world.sourceId, REGIONS, "table");
  await signInOwner(page);
  await page.goto(`/dashboards/${id}/panels/p/edit?viz=open`);
  await expect(
    page.locator(".panel-editor__preview").getByRole("cell", { name: "Nord", exact: true }).first(),
  ).toBeVisible();
  await picker(page)
    .getByRole("radio", { name: t("picker.view.all") })
    .click();
  await page.keyboard.press("/");
  await page.keyboard.type("torte");
  const pie = tile(page, t("panels.type.piechart"));
  await expect(pie).toHaveAttribute("aria-disabled", "true");
  await expect(pie).toHaveAccessibleDescription(
    `${t("picker.need.number")} ${t("picker.have.noNumber")}`,
  );
  await pie.focus();
  await page.keyboard.press("Enter");
  await expect(pie).not.toBeChecked();
  const offer = page.getByRole("button", {
    name: t("picker.addStep", { step: t("analysis.kind.group") }),
  });
  await expect(offer).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(pie).toBeFocused();
  // The step is in the list, and with it the type fits.
  await expect(
    page.getByRole("tab", { name: new RegExp(`^${t("analysis.steps.title")}`) }),
  ).toHaveAttribute("aria-selected", "true");
  await expect(pie).not.toHaveAttribute("aria-disabled", "true");
});

test("the arrow keys move and choose; Escape empties the search, then closes", async ({
  page,
  world,
}) => {
  const id = await dashboardWith(world.sourceId, SALES);
  await signInOwner(page);
  await page.goto(`/dashboards/${id}/panels/p/edit?viz=open`);
  const current = tile(page, t("dashboards.panels.timeseries"));
  await expect(current).toBeChecked();
  await expect(picker(page).locator("[data-live]").first()).toBeVisible();
  await current.focus();
  await page.keyboard.press("ArrowRight");
  await expect(current).not.toBeChecked();
  await page.keyboard.press("ArrowLeft");
  await expect(current).toBeChecked();
  await page.keyboard.press("/");
  const search = picker(page).getByRole("searchbox");
  await expect(search).toBeFocused();
  await page.keyboard.type("zzz");
  await expect(picker(page).getByText(t("picker.none"))).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(search).toHaveValue("");
  await page.keyboard.press("Escape");
  await expect(picker(page)).toHaveCount(0);
  // The editor itself is still open.
  await expect(
    page.getByRole("button", { name: t("dashboards.editor.pickerChange"), exact: true }),
  ).toBeFocused();
});

test("on a phone it is a sheet of rows that never scrolls sideways", async ({ page, world }) => {
  const id = await dashboardWith(world.sourceId, SALES);
  await page.setViewportSize({ width: 360, height: 740 });
  await signInOwner(page);
  await page.goto(`/dashboards/${id}/panels/p/edit?viz=open`);
  const sheet = page.getByRole("dialog", { name: t("dashboards.editor.visualization") });
  await expect(sheet.locator("[data-live]").first()).toBeVisible();
  const { wide, rows } = await sheet.evaluate((dialog) => ({
    wide: dialog.scrollWidth - dialog.clientWidth,
    rows: [...dialog.querySelectorAll(".chart-picker__tiles .choice-card")].map((card) => {
      const box = card.getBoundingClientRect();
      const picture = card.querySelector(".choice-card__picture")?.getBoundingClientRect();
      const name = card.querySelector(".choice-card__line")?.getBoundingClientRect();
      return {
        left: Math.round(box.left),
        height: box.height,
        beside: picture !== undefined && name !== undefined && name.left >= picture.right,
      };
    }),
  }));
  expect(wide).toBeLessThanOrEqual(0);
  expect(new Set(rows.map((row) => row.left)).size, "one column").toBe(1);
  expect(rows.every((row) => row.height >= 44 && row.beside)).toBe(true);
  // A tap chooses and leaves the sheet open.
  await tile(page, t("dashboards.panels.stat")).click();
  await expect(tile(page, t("dashboards.panels.stat"))).toBeChecked();
  await expect(sheet).toBeVisible();
  // Escape empties the search before it closes the sheet.
  const search = sheet.getByRole("searchbox");
  await search.fill("torte");
  await page.keyboard.press("Escape");
  await expect(search).toHaveValue("");
  await expect(sheet).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);
});

test("the Back button closes the phone sheet after a choice and stays in the editor", async ({
  page,
  world,
}) => {
  const id = await dashboardWith(world.sourceId, SALES);
  await page.setViewportSize({ width: 360, height: 740 });
  await signInOwner(page);
  // Into the editor within the app: Back from a page just loaded would leave the app itself.
  await page.goto(`/dashboards/${id}`);
  await startEditing(page);
  await panelAction(page, "Sales", "dashboards.panel.editNamed");
  await page
    .getByRole("button", { name: t("dashboards.editor.pickerChange"), exact: true })
    .click();
  const sheet = page.getByRole("dialog", { name: t("dashboards.editor.visualization") });
  await tile(page, t("dashboards.panels.stat")).click();
  await expect(tile(page, t("dashboards.panels.stat"))).toBeChecked();
  await page.goBack();
  await expect(sheet).toHaveCount(0);
  await expect(page).toHaveURL(/\/panels\/p\/edit/);
  await expect(page.locator(".chart-choice__name")).toHaveText(t("dashboards.panels.stat"));
});
