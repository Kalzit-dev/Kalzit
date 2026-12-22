import { t } from "./support/i18n";
import { expect, signInOwner, test } from "./support/test";
import { loadSourceRow } from "./support/ui";

/**
 * The data source list of the 0.8.6 UI pass (docs/quality/ui/ui-pass-086.md, batch E): the table
 * fits its card with the full sidebar (UIP-2), and on a phone the toolbar's fields take the whole
 * width while the page's two buttons stay in one row (UIP-18).
 */
for (const width of [1280, 1024]) {
  test.describe(`the data source list at ${width} px`, () => {
    test.use({ viewport: { width, height: 900 }, locale: "de-DE" });

    test("the table fits its card and nothing scrolls sideways", async ({ page, world }) => {
      await signInOwner(page, "de");
      await page.goto("/data-sources");
      const table = page.getByRole("table");
      await loadSourceRow(page, table.getByText(world.sourceName, { exact: true }), "de");
      const sizes = await table.evaluate((element) => {
        const frame = element.parentElement as HTMLElement;
        return {
          frame: [frame.scrollWidth, frame.clientWidth],
          page: [document.documentElement.scrollWidth, document.documentElement.clientWidth],
        };
      });
      expect(sizes.frame[0]).toBeLessThanOrEqual(sizes.frame[1] ?? 0);
      expect(sizes.page[0]).toBeLessThanOrEqual(sizes.page[1] ?? 0);
    });
  });
}

// Final UI run FR-1: pages are capped on a wide screen, but the list with its side panel open
// takes the whole width, so the table beside the panel does not scroll sideways in its frame.
test.describe("the data source list at 2560 px with its side panel open", () => {
  test.use({ viewport: { width: 2560, height: 1440 }, locale: "de-DE" });

  test("takes the whole width, the table does not scroll sideways", async ({ page, world }) => {
    await signInOwner(page, "de");
    await page.goto("/data-sources");
    const table = page.getByRole("table");
    const name = table.getByText(world.sourceName, { exact: true });
    await loadSourceRow(page, name, "de");
    // A click on the row itself, beside its links and buttons, opens the panel.
    const cell = page.getByText(world.sourceName, { exact: true });
    await table.getByRole("row").filter({ has: cell }).dispatchEvent("click");
    await expect(page.locator(".ds-layout--drawer")).toBeVisible();
    // The panel may hold a table of its own: the list's table by its class.
    const sizes = await page.locator(".ds-table").evaluate((element) => {
      const frame = element.parentElement as HTMLElement;
      const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
      return {
        frame: [frame.scrollWidth, frame.clientWidth],
        page: (element.closest(".page") as HTMLElement).getBoundingClientRect().width,
        cap: 72 * rem,
      };
    });
    expect(sizes.page).toBeGreaterThan(sizes.cap);
    expect(sizes.frame[0]).toBeLessThanOrEqual(sizes.frame[1] ?? 0);
  });
});

test.describe("the data source list on a phone", () => {
  test.use({ viewport: { width: 360, height: 900 }, locale: "de-DE" });

  test("full-width toolbar fields and one row of page actions", async ({ page }) => {
    await signInOwner(page, "de");
    await page.goto("/data-sources");
    const toolbar = page.getByRole("group", { name: t("datasources.filter.label", {}, "de") });
    await expect(toolbar).toBeVisible();
    const widths = await toolbar.evaluate((element) => {
      const row = element.getBoundingClientRect().width;
      return [...element.children].map((child) =>
        Math.round(child.getBoundingClientRect().width - row),
      );
    });
    // Every field and the test button span the toolbar.
    for (const gap of widths) {
      expect(Math.abs(gap)).toBeLessThanOrEqual(1);
    }
    // Exact names: other specs make sources named after the trash ("Papierkorb ...").
    const add = page.getByRole("link", { name: t("datasources.add", {}, "de"), exact: true });
    const trash = page.getByRole("link", {
      name: t("datasources.trash.link", {}, "de"),
      exact: true,
    });
    const [a, b] = [await add.boundingBox(), await trash.boundingBox()];
    expect(a).not.toBeNull();
    expect(b).not.toBeNull();
    if (a !== null && b !== null) {
      // One row, the primary last.
      expect(Math.abs(a.y - b.y)).toBeLessThanOrEqual(1);
      expect(a.x).toBeGreaterThan(b.x);
    }
  });
});
