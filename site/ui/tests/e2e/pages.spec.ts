import { readdirSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test } from "@playwright/test";
import {
  chooseTheme,
  expectAxeClean,
  expectNoSidewaysScroll,
  waitForExamples,
  watch,
} from "./support";

/**
 * Every component page, once wide and light in English and once narrow and dark in German:
 * nothing from outside, no errors, no sideways scroll, axe clean, every live example ready.
 * site.spec.ts checks Button, Dialog and Table in all four combinations.
 */
const CONTENT = resolve(import.meta.dirname, "../../src/content/components");
const SLUGS = readdirSync(CONTENT)
  .filter((name) => name.endsWith(".en.md"))
  .map((name) => name.replace(/\.en\.md$/, ""))
  .filter((slug) => !["button", "dialog", "table"].includes(slug));

const RUNS = [
  { locale: "en", width: 1280, theme: "light", prefix: "/components/" },
  { locale: "de", width: 360, theme: "night", prefix: "/de/komponenten/" },
];

for (const slug of SLUGS) {
  for (const run of RUNS) {
    test(`${run.prefix}${slug}/ at ${run.width}, ${run.theme}: clean`, async ({ page }) => {
      const seen = watch(page);
      await page.setViewportSize({ width: run.width, height: 900 });
      await chooseTheme(page, run.theme);
      await page.goto(`${run.prefix}${slug}/`);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await waitForExamples(page);
      await expectNoSidewaysScroll(page);
      await expectAxeClean(page);
      expect(seen.external).toEqual([]);
      expect(seen.errors).toEqual([]);
    });
  }
}
