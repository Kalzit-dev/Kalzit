import { baseUrl } from "./support/api";
import { systemColor } from "./support/colors";
import { expect, test } from "./support/test";
import { GALLERY_PATH } from "./visual/kitGallery";

/**
 * A pressed button in forced colors (Windows high contrast) keeps the colors the kit gives it
 * (button.css), so its focus ring has to be given a system color as well: left alone it would keep
 * the app's gray, which can be the color of the system's page.
 */
for (const colorScheme of ["light", "dark"] as const) {
  test(`forced colors, ${colorScheme}: a pressed button shows its focus ring`, async ({
    browser,
  }) => {
    const context = await browser.newContext({
      baseURL: baseUrl(),
      locale: "en-US",
      colorScheme,
      forcedColors: "active",
      reducedMotion: "reduce",
      viewport: { width: 1280, height: 800 },
    });
    const page = await context.newPage();
    await page.goto(GALLERY_PATH);
    await expect(page.getByRole("heading", { name: "Kit gallery", level: 1 })).toBeVisible();
    const pressed = page
      .locator('.button--pressed[aria-pressed="true"]:enabled:not([aria-disabled="true"])')
      .first();
    await pressed.focus();
    // Back with the keyboard, which is what shows the ring.
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Tab");
    await expect(pressed).toBeFocused();
    const ring = await pressed.evaluate((node) => {
      const { outlineColor, outlineStyle } = getComputedStyle(node);
      return `${outlineStyle} ${outlineColor}`;
    });
    expect(ring).toBe(`solid ${await systemColor(page, "CanvasText")}`);
    await context.close();
  });
}
