import type { Browser } from "@playwright/test";
import { baseUrl } from "./support/api";
import { seriousViolations } from "./support/axe";
import { shareBehindText, systemColor } from "./support/colors";
import { expect, test } from "./support/test";
import { GALLERY_PATH, STEPS } from "./visual/kitGallery";

/**
 * The kit gallery (ui/src/kitGallery, board KitCss087 frame 13) has no serious accessibility
 * violation: every component of the kit at rest and every state it opens (a popover, a drawer, a
 * dialog, a menu, a toast, the select's list), in both themes and on a phone. The page is part of
 * the e2e build only (KALZIT_KIT_GALLERY=1, scripts/kit-gallery.mjs); a release build has none.
 */

const VARIANTS = [
  { colorScheme: "light", width: 1280, height: 800 },
  { colorScheme: "dark", width: 1280, height: 800 },
  { colorScheme: "light", width: 360, height: 780 },
] as const;

for (const variant of VARIANTS) {
  test.describe(`${variant.colorScheme} theme, ${variant.width} px`, () => {
    async function open(browser: Browser) {
      const context = await browser.newContext({
        baseURL: baseUrl(),
        locale: "en-US",
        colorScheme: variant.colorScheme,
        viewport: { width: variant.width, height: variant.height },
      });
      const page = await context.newPage();
      await page.goto(GALLERY_PATH);
      await expect(page.getByRole("heading", { name: "Kit gallery", level: 1 })).toBeVisible();
      return { context, page };
    }

    test("at rest: no serious accessibility violations", async ({ browser }) => {
      const { context, page } = await open(browser);
      // The kit's texts from the areas' chunks are there, not their keys.
      await expect(page.getByText("Page 1 of 9", { exact: true })).toBeVisible();
      expect(await seriousViolations(page)).toEqual([]);
      await context.close();
    });

    test("a padded card's title starts on its content's edge", async ({ browser }) => {
      const { context, page } = await open(browser);
      const card = page.getByRole("region", { name: "Padded card" });
      const title = await card.getByRole("heading", { name: "Padded card" }).boundingBox();
      const content = await card.getByText("Content of the card.").boundingBox();
      expect(title).not.toBeNull();
      expect(content).not.toBeNull();
      // Not one inset further in than the content (the card's inset and the title line's own).
      expect(Math.abs((title?.x ?? 0) - (content?.x ?? 0))).toBeLessThan(1);
      await context.close();
    });

    for (const step of STEPS.filter((candidate) => candidate.name.includes("open"))) {
      test(`${step.group} ${step.name}: no serious accessibility violations`, async ({
        browser,
      }) => {
        const { context, page } = await open(browser);
        await step.run(page);
        expect(await seriousViolations(page)).toEqual([]);
        await context.close();
      });
    }
  });
}

/**
 * Forced colors (Windows high contrast): the browser puts a box in the color of the page behind
 * the text of a control, unless the control opts out. On the selection's fill that box hid the
 * text: nothing of the fill is left there. Without the box it is everything but the letters.
 */
for (const colorScheme of ["light", "dark"] as const) {
  test(`forced colors, ${colorScheme}: what is chosen is readable`, async ({ browser }) => {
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
    const chosen = {
      tab: page.locator('.tabs__tab[aria-selected="true"]:enabled'),
      part: page.locator('.segmented-control__option[aria-checked="true"]:enabled'),
      tag: page.locator('.tag--selectable[aria-pressed="true"]:enabled'),
      "figure tile": page.locator('.figure-tile--button[aria-pressed="true"]'),
    };
    for (const [name, all] of Object.entries(chosen)) {
      const count = await all.count();
      expect(count, name).toBeGreaterThan(0);
      for (let i = 0; i < count; i += 1) {
        const label = `${name} "${await all.nth(i).textContent()}"`;
        expect(await shareBehindText(all.nth(i), "Highlight"), label).toBeGreaterThan(0.5);
      }
    }
    // The option the keys are on, in the list of a select.
    const select = page.getByRole("combobox").and(page.locator("button:enabled")).first();
    // The page scrolls to it first: a list closes when the page scrolls under it.
    await select.evaluate(
      (button) =>
        new Promise<void>((resolve) => {
          button.scrollIntoView({ block: "center" });
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
        }),
    );
    await select.click();
    const option = page.locator(".select-option--active");
    await expect(option).toHaveCount(1);
    expect(
      await shareBehindText(option.locator(".select-option__label"), "Highlight"),
      "option",
    ).toBeGreaterThan(0.5);
    await page.keyboard.press("Escape");
    await expect(option).toHaveCount(0);
    // The focus ring is a system color as well: these elements keep the colors they are given.
    const ringed = { ...chosen, switch: page.locator(".settings-switch:enabled") };
    for (const [name, all] of Object.entries(ringed)) {
      const one = all.first();
      await one.focus();
      await page.keyboard.press("Shift+Tab");
      await page.keyboard.press("Tab");
      await expect(one, name).toBeFocused();
      const ring = await one.evaluate((node) => {
        const { outlineColor, outlineStyle } = getComputedStyle(node);
        return `${outlineStyle} ${outlineColor}`;
      });
      // Inside a part the ring lies on the fill, around the others on the page.
      const color = await systemColor(page, name === "part" ? "HighlightText" : "CanvasText");
      expect(ring, `${name}: focus ring`).toBe(`solid ${color}`);
    }
    await context.close();
  });
}
