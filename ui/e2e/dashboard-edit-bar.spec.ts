import { Api, unique } from "./support/api";
import { t } from "./support/i18n";
import { findOverflow } from "./support/overflow";
import { expect, signInOwner, test } from "./support/test";

/** The dashboard's bar while editing (board DashboardTopbar, frame 5). */

for (const variant of [
  { locale: "en-US", language: "en" },
  { locale: "de-DE", language: "de" },
] as const) {
  test.describe(`the edit bar of a dashboard, ${variant.language}`, () => {
    test.use({ locale: variant.locale });

    for (const width of [1440, 1280, 1024, 820]) {
      test(`${width} px: one row at the right, and Edit moves nothing`, async ({ page, world }) => {
        await page.setViewportSize({ width, height: 900 });
        await signInOwner(page, variant.language);
        await page.goto(`/dashboards/${world.dashboardId}`);
        const text = (key: Parameters<typeof t>[0]) => t(key, {}, variant.language);
        const bar = page.locator(".dash-toolbar");
        await expect(page.getByRole("group", { name: "Sales" })).toBeVisible();
        const measure = () =>
          bar.evaluate((row) => {
            const start = row.querySelector(".dash-toolbar__start");
            const box = row.getBoundingClientRect();
            return {
              height: Math.round(box.height),
              filters: Math.round((start?.getBoundingClientRect().top ?? 0) - box.top),
              // Tab goes as the eye does: the filters after the tools where they stand below them.
              inOrder: (() => {
                const tools = row.querySelector(".dash-toolbar__tools");
                if (start === null || tools === null) return false;
                const below =
                  start.getBoundingClientRect().width > 0 &&
                  start.getBoundingClientRect().top >= tools.getBoundingClientRect().bottom - 1;
                const order = tools.compareDocumentPosition(start);
                return below === ((order & Node.DOCUMENT_POSITION_FOLLOWING) !== 0);
              })(),
            };
          });
        await expect.poll(async () => (await measure()).inOrder).toBe(true);
        const viewed = await measure();
        await page.getByRole("button", { name: text("dashboards.edit"), exact: true }).click();
        const tools = page.getByRole("group", { name: text("toolbar.editing"), exact: true });
        await expect(tools).toBeVisible();
        await expect.poll(measure).toEqual(viewed);

        const save = tools.getByRole("button", { name: text("dashboards.save"), exact: true });
        await expect(save).toBeVisible();
        await expect(save).toBeDisabled();
        const boxes = await tools.locator("button").evaluateAll((all) =>
          all
            .map((one) => one.getBoundingClientRect())
            .filter((box) => box.width > 0)
            .map((box) => ({ middle: box.top + box.height / 2, end: box.right })),
        );
        const middles = boxes.map((box) => box.middle);
        expect(Math.max(...middles) - Math.min(...middles)).toBeLessThanOrEqual(2);
        const end = await bar.evaluate((row) => row.getBoundingClientRect().right);
        expect(Math.abs(end - Math.max(...boxes.map((box) => box.end)))).toBeLessThanOrEqual(2);
        expect((await findOverflow(page)).offenders).toEqual([]);

        // What left the row is in the menu.
        await tools.getByRole("button", { name: text("toolbar.more"), exact: true }).click();
        const menu = page.getByRole("menu", { name: text("toolbar.more") });
        await expect(menu.getByRole("menuitem", { name: text("toolbar.time.back") })).toBeVisible();
        await expect(
          menu.getByRole("menuitem", { name: text("toolbar.shareButton"), exact: true }),
        ).toBeVisible();
      });
    }
  });
}

test("a half-typed filter stays as it is when the sidebar moves it below the tools", async ({
  page,
}) => {
  const owner = await Api.owner();
  let dashboardId = "";
  try {
    dashboardId = await owner.createDashboard({
      schemaVersion: 2,
      title: unique("Typed filters"),
      timeRange: { from: "now-6h", to: "now" },
      variables: ["Customer", "Region", "Product"].map((label) => ({
        name: label.toLowerCase(),
        label,
        type: "textbox",
        current: { value: "" },
      })),
      panels: [],
    });
  } finally {
    await owner.dispose();
  }
  await signInOwner(page);
  await page.goto(`/dashboards/${dashboardId}`);
  const field = page.getByRole("textbox", { name: "Region" });
  const bar = page.locator(".dash-toolbar");
  /** Whether the filters stand below the tools, in the document and on the screen. */
  const below = () =>
    bar.evaluate((row) => {
      const start = row.querySelector(".dash-toolbar__start") as HTMLElement;
      const tools = row.querySelector(".dash-toolbar__tools") as HTMLElement;
      const after = (tools.compareDocumentPosition(start) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
      const under = start.getBoundingClientRect().top >= tools.getBoundingClientRect().bottom - 1;
      return after === under ? (after ? "below" : "beside") : "moving";
    });
  // The widest window at which the open sidebar leaves the filters no room beside the tools.
  await page.setViewportSize({ width: 2000, height: 900 });
  await expect(field).toBeVisible();
  let width = 2000;
  while (width > 800) {
    await page.setViewportSize({ width, height: 900 });
    await expect.poll(below).not.toBe("moving");
    if ((await below()) === "below") break;
    width -= 40;
  }
  expect(await below()).toBe("below");

  await field.click();
  await page.keyboard.type("No");
  const address = page.url();
  const sidebar = page.getByRole("button", { name: t("nav.sidebar"), exact: true });
  for (const place of ["beside", "below"]) {
    // Without the pointer or the keys, which would take the focus out of the field.
    await sidebar.evaluate((button) => (button as HTMLElement).click());
    await expect.poll(below).toBe(place);
    await expect(field).toBeFocused();
    await expect(field).toHaveValue("No");
    // Not taken over yet: leaving the field would do that, and put it into the address.
    expect(page.url()).toBe(address);
  }
  await page.keyboard.type("rd");
  await expect(field).toHaveValue("Nord");
});
