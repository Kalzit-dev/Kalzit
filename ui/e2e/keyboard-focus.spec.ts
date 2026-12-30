import type { Locator, Page } from "@playwright/test";
import { Api, regionDashboard, unique } from "./support/api";
import { seriousViolations } from "./support/axe";
import { FOCUSABLE, judgeAll, measureFocusRings } from "./support/frame-rules";
import { settle } from "./support/guard-pages";
import { t } from "./support/i18n";
import { MONGO_FIXTURE, serviceAddress } from "./support/services";
import { expect, signInOwner, test } from "./support/test";
import { SWEEP_PAGES } from "./sweep/pages";

/**
 * The keyboard's way through the page: boxes that scroll on their own are reached and moved with
 * it (WCAG 2.1.1), and a dialog that closes leaves the focus where the person was working, never
 * on the page as a whole.
 */

const NAMES = Array.from({ length: 16 }, (_, i) => `Region ${String(i + 1).padStart(2, "0")}`);
const MANY = NAMES.map((name, i) => `SELECT '${name}' AS land, ${i + 5} AS anteil`).join(
  " UNION ALL ",
);

/** Tabs until `box` has the focus; how many stops there are before it does not matter. */
async function tabTo(page: Page, box: Locator): Promise<void> {
  for (let stop = 0; stop < 60; stop += 1) {
    if (await box.evaluate((element) => element === document.activeElement)) {
      return;
    }
    await page.keyboard.press("Tab");
  }
  throw new Error("Tab never reached the box");
}

test("a panel whose content scrolls is reached with Tab and moved with the arrow keys", async ({
  page,
  world,
}) => {
  const owner = await Api.owner();
  const id = await owner.createDashboard({
    schemaVersion: 1,
    title: unique("Kleine Panels"),
    timeRange: { from: "now-6h", to: "now" },
    variables: [],
    panels: [
      {
        id: "pie",
        type: "piechart",
        title: "Anteile",
        grid: { x: 0, y: 0, w: 8, h: 6 },
        targets: [{ refId: "A", datasourceId: world.sourceId, query: { sql: MANY } }],
        options: {},
      },
    ],
  });
  try {
    await signInOwner(page);
    await page.goto(`/dashboards/${id}`);
    const legend = page.locator("[data-panel-id='pie']").getByRole("list", {
      name: t("panels.section.legend"),
    });
    await expect(legend).toBeVisible();
    const room = await legend.evaluate((box) => box.scrollHeight - box.clientHeight);
    expect(room, "the legend scrolls, or this test shows nothing").toBeGreaterThan(1);
    await tabTo(page, legend);
    await page.keyboard.press("ArrowDown");
    await expect.poll(() => legend.evaluate((box) => box.scrollTop)).toBeGreaterThan(0);
    expect(await seriousViolations(page)).toEqual([]);
  } finally {
    await owner.dispose();
  }
});

test("the distribution and document panels are reached with Tab and scroll from the keyboard", async ({
  page,
}) => {
  const hosts = serviceAddress("KALZIT_E2E_MONGODB");
  const owner = await Api.owner();
  try {
    const datasourceId = await owner.createSource(
      unique("Bestellungen"),
      "mongodb",
      { hosts, database: MONGO_FIXTURE.database, user: MONGO_FIXTURE.user },
      { password: MONGO_FIXTURE.password },
    );
    const query = { collection: MONGO_FIXTURE.collection, pipeline: "[]" };
    const panel = (id: string, title: string, x: number) => ({
      id,
      type: id,
      title,
      grid: { x, y: 0, w: 8, h: 5 },
      targets: [{ refId: "A", datasourceId, query }],
      options: {},
    });
    const id = await owner.createDashboard({
      schemaVersion: 1,
      title: unique("Kleine Dokumente"),
      timeRange: { from: "now-6h", to: "now" },
      variables: [],
      panels: [panel("distribution", "Verteilung", 0), panel("document", "Bestellung", 8)],
    });
    await signInOwner(page);
    await page.goto(`/dashboards/${id}`);
    const boxes = [
      page.locator("[data-panel-id='distribution'] .dist"),
      page.locator("[data-panel-id='document'] .doc-card"),
    ];
    for (const box of boxes) {
      await expect(box).toBeVisible();
      const room = await box.evaluate((element) => element.scrollHeight - element.clientHeight);
      expect(room, "the panel scrolls, or this test shows nothing").toBeGreaterThan(1);
      await tabTo(page, box);
      await page.keyboard.press("ArrowDown");
      await expect.poll(() => box.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
    }
    expect(await seriousViolations(page)).toEqual([]);
  } finally {
    await owner.dispose();
  }
});

test("the handbook's search list follows the arrow keys", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 420 });
  await signInOwner(page);
  await page.goto("/handbook/explore");
  const field = page.getByRole("combobox", { name: t("handbook.search.label") });
  await field.fill("dashboard");
  const list = page.getByRole("listbox", { name: t("handbook.search.results") });
  await expect(list.getByRole("option").first()).toBeVisible();
  const room = await list.evaluate((box) => box.scrollHeight - box.clientHeight);
  expect(room, "the list scrolls, or this test shows nothing").toBeGreaterThan(1);
  // Up from the first entry leads to the last one.
  await page.keyboard.press("ArrowUp");
  const last = list.getByRole("option").last();
  await expect(last).toHaveAttribute("aria-selected", "true");
  await expect(last).toBeInViewport({ ratio: 0.9 });
  expect(await seriousViolations(page)).toEqual([]);
});

/** On a phone Share is in the sheet behind the toolbar's "…". */
async function shareOnPhone(page: Page): Promise<void> {
  await page.getByRole("button", { name: t("toolbar.more"), exact: true }).click();
  await page
    .getByRole("dialog", { name: t("toolbar.more") })
    .getByRole("menuitem", { name: t("toolbar.shareButton"), exact: true })
    .click();
}

test("a dialog keeps the focus when its tabs become a select on a phone, and back", async ({
  page,
  world,
}) => {
  const focusInside = (dialog: Locator) =>
    dialog.evaluate(async (box) => {
      // The browser takes the focus from a hidden element when it draws, not at once.
      for (let frame = 0; frame < 3; frame += 1) {
        await new Promise((resolve) => requestAnimationFrame(resolve));
      }
      return box.contains(document.activeElement);
    });
  await page.setViewportSize({ width: 360, height: 800 });
  await signInOwner(page);
  await page.goto(`/dashboards/${world.dashboardId}`);
  await shareOnPhone(page);
  const dialog = page.getByRole("dialog");
  const tabs = t("sharing.dialog.tabs");
  const select = dialog.getByRole("combobox", { name: tabs, exact: true });
  await expect(select, "the tabs are a select, or this test shows nothing").toBeVisible();
  expect(await focusInside(dialog), "after opening").toBe(true);
  await select.focus();
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(select).toHaveCount(0);
  await expect(dialog.getByRole("tablist", { name: tabs })).toBeVisible();
  expect(await focusInside(dialog), "after the window grew").toBe(true);
});

test("a dialog opened from the phone's sheet gives the focus back to the sheet's button", async ({
  page,
  world,
}) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await signInOwner(page);
  await page.goto(`/dashboards/${world.dashboardId}`);
  await shareOnPhone(page);
  const dialog = page.getByRole("dialog");
  await expect(
    dialog.getByRole("combobox", { name: t("sharing.dialog.tabs"), exact: true }),
  ).toBeVisible();
  // The dialog itself holds the focus, or something in it.
  await expect(page.locator('[role="dialog"]:focus, [role="dialog"] :focus')).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  // The entry that opened it went with the sheet.
  await expect(page.getByRole("button", { name: t("toolbar.more"), exact: true })).toBeFocused();
});

test("a menu or the time picker that a resize closes leaves the focus on its button", async ({
  page,
  world,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signInOwner(page);
  await page.goto(`/dashboards/${world.dashboardId}`);
  const share = page.getByRole("button", { name: t("toolbar.shareOptions"), exact: true });
  await share.click();
  await expect(page.getByRole("menu", { name: t("toolbar.shareOptions") })).toBeVisible();
  await page.setViewportSize({ width: 1400, height: 900 });
  await expect(page.getByRole("menu")).toHaveCount(0);
  await expect(share).toBeFocused();

  const time = page.locator(".time-picker__button").first();
  await time.click();
  const picker = page.getByRole("dialog", { name: t("dashboards.time.title") });
  await expect(picker.getByRole("searchbox")).toBeFocused();
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(picker).toHaveCount(0);
  await expect(time).toBeFocused();

  // A click elsewhere still decides itself where the focus goes.
  await share.click();
  await expect(page.getByRole("menu")).toBeVisible();
  const more = page.getByRole("button", { name: t("toolbar.more"), exact: true });
  await more.click();
  await expect(page.getByRole("menu", { name: t("toolbar.more") })).toBeVisible();
  await expect(
    page
      .getByRole("menu", { name: t("toolbar.more") })
      .getByRole("menuitem")
      .first(),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(more).toBeFocused();
});

test("deleting a row leaves the focus on the page's heading, not on the page", async ({
  page,
  world,
}) => {
  const owner = await Api.owner();
  const title = unique("Endgültig weg");
  try {
    await owner.trashDashboard(await owner.createDashboard(regionDashboard(title, world.sourceId)));
    await signInOwner(page);
    await page.goto("/dashboards/trash");
    const purge = page.getByRole("button", { name: t("dashboards.trash.purgeNamed", { title }) });
    await purge.focus();
    await page.keyboard.press("Enter");
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await page.keyboard.press("Tab");
    await page.keyboard.press("Enter");
    await expect(dialog).toHaveCount(0);
    await expect(purge).toHaveCount(0);
    await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
  } finally {
    await owner.dispose();
  }
});

test("the installation help's long commands and wide tables are reached with Tab on a phone", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto("/help/installation");
  await expect(page.getByRole("heading", { level: 1, name: "Installation" })).toBeVisible();
  // Every box that scrolls sideways is a stop with a name; the others are none.
  const boxes = () =>
    page.locator(".help__body :is(pre, table)").evaluateAll((all) =>
      all.map((box) => ({
        scrolls: box.scrollWidth > box.clientWidth + 1,
        stop: (box as HTMLElement).tabIndex === 0 && box.hasAttribute("aria-label"),
      })),
    );
  await expect
    .poll(async () => (await boxes()).filter((one) => one.scrolls !== one.stop))
    .toEqual([]);
  expect((await boxes()).filter((one) => one.scrolls).length).toBeGreaterThan(0);
  const code = page.locator(".help__body pre[data-scroll-stop]").first();
  await code.focus();
  await page.keyboard.press("ArrowRight");
  await expect.poll(() => code.evaluate((box) => box.scrollLeft)).toBeGreaterThan(0);
  expect(await seriousViolations(page)).toEqual([]);
});

test.describe("in German", () => {
  test.use({ locale: "de-DE" });

  // The ring guard opens its pages in English; the longer German words end the options elsewhere.
  test("the panel editor's options show every focus ring whole", async ({ page, world }) => {
    await signInOwner(page, "de");
    const editor = SWEEP_PAGES.find((one) => one.name === "new panel");
    if (editor === undefined) throw new Error("the sweep has no page of that name");
    await editor.prepare?.(page, world);
    await page.goto(`/dashboards/${world.dashboardId}/panels/new`);
    await editor.ready(page, world, "de");
    for (const width of [1280, 1500]) {
      await page.setViewportSize({ width, height: 900 });
      await settle(page);
      // A key first: focus from code then shows the ring as Tab does.
      await page.keyboard.press("Tab");
      const focus = FOCUSABLE.split(",")
        .map((one) => `.editor-splits__options ${one.trim()}`)
        .join(", ");
      const rings = await page.evaluate(measureFocusRings, { focus, max: 400 });
      expect(rings.length).toBeGreaterThan(10);
      expect(judgeAll(rings), `${width} px`).toEqual([]);
    }
  });
});
