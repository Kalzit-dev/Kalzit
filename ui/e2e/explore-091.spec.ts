import type { Page } from "@playwright/test";
import { t } from "./support/i18n";
import { findOverflow } from "./support/overflow";
import { tabsOrSelect } from "./support/tabs";
import { expect, signInOwner, test } from "./support/test";

/** The frame of Explore (board Explore091, frames 2 and 3). */

const bar = (page: Page, language: "de" | "en") =>
  page.getByRole("group", { name: t("explore.bar.label", {}, language), exact: true });

for (const variant of [
  { locale: "en-US", language: "en" },
  { locale: "de-DE", language: "de" },
] as const) {
  test.describe(`the work bar of Explore, ${variant.language}`, () => {
    test.use({ locale: variant.locale });

    test("stays one row and folds into More as the window gets narrow", async ({ page, world }) => {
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
      // Wide enough for the history's button to stand in the bar in both languages.
      await page.setViewportSize({ width: 1440, height: 900 });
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
      // Selected with the keyboard, as a person does. `fill` selects by script; most likely CodeMirror
      // hears of that a moment later: text that comes first is typed over a selection the editor
      // does not know of yet, is left to the browser (editorInput.ts), and Chrome styles it inline,
      // which the server's CSP refuses.
      const write = async (value: string) => {
        await text.click();
        await page.keyboard.press("ControlOrMeta+A");
        await page.keyboard.insertText(value);
      };
      await write(query(5));
      await expect.poll(lines).toBe(5);
      await write(query(20));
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
      await signInOwner(page, variant.language);
      await page.goto(`/explore?source=${world.sourceId}`);
      const row = page.locator(".explore__result .toolbar-row:not([data-measure])").first();
      await expect(row).toBeVisible();
      // The blocked way to a dashboard says the same to screen readers.
      await expect(
        row.getByRole("paragraph").filter({ hasText: say("explore.result.notRun") }),
      ).toBeVisible();
      await page
        .getByRole("textbox", { name: say("datasources.editor.label"), exact: true })
        .fill("SELECT 1 AS one");
      await bar(page, variant.language)
        .getByRole("button", { name: say("explore.run"), exact: true })
        .click();
      await expect(tabsOrSelect(row, say("explore.result"))).toBeVisible();
      // A phone has a row of its own (the next test).
      for (const width of [1440, 1024, 768]) {
        await page.setViewportSize({ width, height: 800 });
        await expect
          .poll(() => row.evaluate((box) => box.scrollWidth <= box.clientWidth + 1))
          .toBe(true);
        // The way to a dashboard is a word at every width, with its whole name.
        const add = row.getByRole("button", { name: say("explore.addToDashboard"), exact: true });
        await expect(add).toBeVisible();
        await expect(add, `${width} px`).toHaveText(/\S/, { useInnerText: true });
        expect((await findOverflow(page)).offenders, `${width} px`).toEqual([]);
      }
    });

    test("fits a phone: one row above the query, one above the result", async ({ page, world }) => {
      const say = (key: Parameters<typeof t>[0]) => t(key, {}, variant.language);
      await signInOwner(page, variant.language);
      for (const width of [360, 390]) {
        await page.setViewportSize({ width, height: 780 });
        await page.goto(`/explore?source=${world.sourceId}`);
        const tools = bar(page, variant.language);
        await expect(tools).toBeVisible();
        await page
          .getByRole("textbox", { name: say("datasources.editor.label"), exact: true })
          .fill("SELECT 1 AS one");
        await tools.getByRole("button", { name: say("explore.run"), exact: true }).click();
        const result = page.getByRole("region", { name: say("explore.result"), exact: true });
        const views = result.getByRole("combobox", { name: say("explore.result"), exact: true });
        await expect(views).toContainText("·");
        for (const row of [tools, page.locator(".result-phone")]) {
          const middles = await row
            .locator("button")
            .evaluateAll((all) =>
              all
                .map((one) => one.getBoundingClientRect())
                .map((box) => Math.round(box.top + box.height / 2)),
            );
          expect(Math.max(...middles) - Math.min(...middles), `${width} px`).toBeLessThanOrEqual(2);
        }
        expect((await findOverflow(page)).offenders, `${width} px`).toEqual([]);
        // The ways on, in the menu at the result.
        await result.getByRole("button", { name: say("explore.result.actions") }).click();
        await expect(
          page.getByRole("menuitem", { name: say("explore.addToDashboard") }),
        ).toBeVisible();
        await page.keyboard.press("Escape");
        // The steps take the result's place and give it back.
        await views.click();
        await page.getByRole("option", { name: say("analysis.steps.title"), exact: true }).click();
        const close = page.getByRole("button", { name: say("explore.steps.close") });
        await expect(close).toBeVisible();
        expect((await findOverflow(page)).offenders, `${width} px, steps`).toEqual([]);
        await close.click();
        await expect(views).toContainText("·");
      }
    });
  });
}
