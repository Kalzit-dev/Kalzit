import { join } from "node:path";
import { Api, fixturesDir, unique } from "./support/api";
import { t } from "./support/i18n";
import { expect, signInOwner, test } from "./support/test";
import { fillQuery } from "./support/ui";

/**
 * A tablet without a mouse (phone audit D6, D9, D10): from 48rem on it keeps the wide layout,
 * but its pointer is a finger. Controls take the touch size, fields the 16 px text, keyboard hints
 * give way to the same sentence without keys, and the shortcut list still opens from the help
 * menu, also for someone with a keyboard on the tablet.
 */

for (const width of [768, 1024]) {
  test.describe(`a touch tablet ${String(width)} px wide`, () => {
    test.use({ viewport: { width, height: 1000 }, isMobile: true, hasTouch: true });

    test("keeps the wide layout with touch sizes, and hints without keys", async ({ page }) => {
      const owner = await Api.owner();
      const id = await owner.createSqliteSource(unique("Tablet"), join(fixturesDir(), "sales.db"));
      await owner.dispose();
      await signInOwner(page);
      await page.goto(`/explore?source=${id}`);

      // The emulated tablet is a touch screen without hover, and wide.
      expect(
        await page.evaluate(() => ({
          touch: matchMedia("(pointer: coarse) and (hover: none)").matches,
          phone: matchMedia("(width < 48rem)").matches,
        })),
      ).toEqual({ touch: true, phone: false });

      await fillQuery(page, "SELECT 1");
      const hint = page.getByRole("region", { name: t("explore.notRun.title") });
      await expect(hint.locator(".touch-only")).toBeVisible();
      await expect(hint.locator(".touch-only")).toHaveText(t("explore.notRun.textTouch"));
      await expect(hint.locator(".keyboard-only")).toBeHidden();
      await expect(page.locator("kbd:visible")).toHaveCount(0);

      // The run button takes the touch size; the query editor (a text field) 16 px text.
      const run = page.getByRole("button", { name: t("explore.run") });
      expect((await run.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
      const fontSize = await page
        .locator(".cm-content")
        .first()
        .evaluate((field) => getComputedStyle(field).fontSize);
      expect(Number.parseFloat(fontSize)).toBeGreaterThanOrEqual(16);

      // Nothing wider than the window.
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
        ),
      ).toBe(true);

      // The shortcut list opens from the help menu by a tap.
      await page.getByRole("button", { name: t("shell.top.help"), exact: true }).click();
      await page.getByRole("menuitem", { name: t("shell.top.shortcuts") }).click();
      await expect(page.getByRole("dialog", { name: t("shortcuts.title") })).toBeVisible();
    });
  });
}
