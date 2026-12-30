import type { Page } from "@playwright/test";
import { t } from "./support/i18n";
import { findOverflow } from "./support/overflow";
import { enableSwitches } from "./support/switches";
import { expect, signInOwner, test } from "./support/test";

/** The new frame of Explore behind its switch (board Explore091, frames 2 and 3). */

const bar = (page: Page, language: "de" | "en") =>
  page.getByRole("group", { name: t("explore.bar.label", {}, language), exact: true });

for (const variant of [
  { locale: "en-US", language: "en" },
  { locale: "de-DE", language: "de" },
] as const) {
  test.describe(`the work bar of Explore, ${variant.language}`, () => {
    test.use({ locale: variant.locale });

    test("stays one row and folds into More as the window gets narrow", async ({ page, world }) => {
      await enableSwitches(page, "explore_091");
      await signInOwner(page, variant.language);
      await page.goto(`/explore?source=${world.sourceId}`);
      await expect(bar(page, variant.language)).toBeVisible();
      const tools = bar(page, variant.language);
      const named = (key: Parameters<typeof t>[0]) =>
        tools.getByRole("button", { name: t(key, {}, variant.language), exact: true });
      for (const width of [1440, 1280, 1024, 768]) {
        await page.setViewportSize({ width, height: 800 });
        await expect(named("explore.run")).toBeVisible();
        // The row folds in the frame after the new width.
        await expect
          .poll(() => tools.evaluate((row) => row.scrollWidth <= row.clientWidth + 1))
          .toBe(true);
        const rows = await tools.locator("button").evaluateAll((all) => {
          const middles = all
            .map((one) => one.getBoundingClientRect())
            .map((box) => Math.round(box.top + box.height / 2));
          return Math.max(...middles) - Math.min(...middles);
        });
        expect(rows, `${width} px`).toBeLessThanOrEqual(2);
        const overflow = await findOverflow(page);
        expect(overflow.offenders, `${width} px`).toEqual([]);
      }
      // What is not in the row is in its menu, under the same name.
      const more = named("explore.bar.more");
      if (await more.isVisible()) {
        await more.click();
        await expect(
          page.getByRole("menuitemcheckbox", {
            name: t("explore.history.button", {}, variant.language),
          }),
        ).toBeVisible();
      } else {
        await expect(named("explore.history.button")).toBeVisible();
      }
    });

    test("names the page in the top bar, and the editor starts near the top", async ({
      page,
      world,
    }) => {
      await page.setViewportSize({ width: 1280, height: 800 });
      await enableSwitches(page, "explore_091");
      await signInOwner(page, variant.language);
      await page.goto(`/explore?source=${world.sourceId}`);
      await expect(bar(page, variant.language)).toBeVisible();
      await expect(page.locator('.breadcrumbs [aria-current="page"]')).toHaveText(
        t("analyses.explore.untitled", {}, variant.language),
      );
      const gap = await page.evaluate(() => {
        const row = document.querySelector(".toolbar-row")?.getBoundingClientRect();
        const header = document.querySelector(".shell__header")?.getBoundingClientRect();
        return row === undefined || header === undefined ? Number.NaN : row.top - header.bottom;
      });
      // Only the page's own spacing between them, no room for a heading.
      expect(gap).toBeGreaterThanOrEqual(0);
      expect(gap).toBeLessThanOrEqual(40);
    });

    test("the editor is as high as its text, up to a limit", async ({ page, world }) => {
      await enableSwitches(page, "explore_091");
      await signInOwner(page, variant.language);
      await page.goto(`/explore?source=${world.sourceId}`);
      const text = page.getByRole("textbox", {
        name: t("datasources.editor.label", {}, variant.language),
        exact: true,
      });
      const scroller = page.locator(".editor-frame .cm-scroller");
      const lines = () =>
        scroller.evaluate((box) => {
          const line = box.querySelector(".cm-line")?.getBoundingClientRect().height ?? Number.NaN;
          const content = box.querySelector(".cm-content") as HTMLElement;
          const { paddingTop, paddingBottom } = getComputedStyle(content);
          const inset = Number.parseFloat(paddingTop) + Number.parseFloat(paddingBottom);
          return Math.round((box.clientHeight - inset) / line);
        });
      await expect(scroller).toBeVisible();
      expect(await lines()).toBe(2);
      const query = (count: number) => Array.from({ length: count }, () => "SELECT 1").join("\n");
      await text.fill(query(5));
      await expect.poll(lines).toBe(5);
      await text.fill(query(20));
      await expect.poll(lines).toBe(12);
      // A press below: the editor gets smaller only after it, so the click arrives.
      const macros = page
        .locator(".editor-frame")
        .getByRole("button", { name: t("datasources.editor.macros", {}, variant.language) });
      await macros.click();
      await expect(macros).toHaveAttribute("aria-expanded", "true");
      expect(await lines()).toBe(12);
      await page.keyboard.press("Escape");
      const history = bar(page, variant.language).getByRole("button", {
        name: t("explore.history.button", {}, variant.language),
        exact: true,
      });
      await text.focus();
      await history.click();
      await expect(history).toHaveAttribute("aria-pressed", "true");
      await expect.poll(lines).toBe(8);
      expect((await findOverflow(page)).offenders).toEqual([]);
    });

    test("the row above the result stays one row and says everything at each width", async ({
      page,
      world,
    }) => {
      const say = (key: Parameters<typeof t>[0]) => t(key, {}, variant.language);
      await enableSwitches(page, "explore_091");
      await signInOwner(page, variant.language);
      await page.goto(`/explore?source=${world.sourceId}`);
      const row = page.locator(".explore__result .toolbar-row:not([data-measure])").first();
      await expect(row).toBeVisible();
      await expect(row.getByText(say("explore.result.notRun"), { exact: true })).toBeVisible();
      await page
        .getByRole("textbox", { name: say("datasources.editor.label"), exact: true })
        .fill("SELECT 1 AS one");
      await bar(page, variant.language)
        .getByRole("button", { name: say("explore.run"), exact: true })
        .click();
      await expect(row.getByRole("tab").first()).toBeVisible();
      for (const width of [1440, 1024, 768, 375]) {
        await page.setViewportSize({ width, height: 800 });
        await expect
          .poll(() => row.evaluate((box) => box.scrollWidth <= box.clientWidth + 1))
          .toBe(true);
        // The way to a dashboard is a word at every width, with its whole name.
        const add = row.getByRole("button", { name: say("explore.addToDashboard"), exact: true });
        await expect(add).toBeVisible();
        expect((await add.innerText()).trim(), `${width} px`).not.toBe("");
        expect((await findOverflow(page)).offenders, `${width} px`).toEqual([]);
      }
    });
  });
}
