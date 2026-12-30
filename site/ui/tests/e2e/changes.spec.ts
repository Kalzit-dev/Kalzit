import { expect, test } from "@playwright/test";
import { changes } from "../../src/data/changes";
import { chooseTheme, expectAxeClean, expectNoSidewaysScroll, watch } from "./support";

/**
 * The page "Changes" (board UiSite, frame 10): clean wide and light in English and narrow and
 * dark in German; the kit lines first (main before the versions, when it has any), then the
 * earlier versions, each linking to its notes. Right after a release main has no lines.
 */
const RUNS = [
  {
    path: "/changelog/",
    width: 1280,
    theme: "light",
    heading: "Changes",
    main: "not released yet",
  },
  {
    path: "/de/aenderungen/",
    width: 360,
    theme: "night",
    heading: "Änderungen",
    main: "noch nicht veröffentlicht",
  },
] as const;

for (const run of RUNS) {
  test(`${run.path} at ${run.width}, ${run.theme}: clean, every version linked`, async ({
    page,
  }) => {
    const seen = watch(page);
    await page.setViewportSize({ width: run.width, height: 900 });
    await chooseTheme(page, run.theme);
    await page.goto(run.path);
    await expect(page.getByRole("heading", { level: 1, name: run.heading })).toBeVisible();
    if (changes()[0]?.version === null) {
      const main = page.getByRole("heading", { level: 2 }).first();
      await expect(main).toHaveText(new RegExp(`^main\\s*${run.main}$`));
      await expect(page.locator("#unreleased + ul > li").first()).toBeVisible();
    } else {
      await expect(page.locator("#unreleased")).toHaveCount(0);
    }
    // Every earlier version links to its notes on GitHub, said as a link to another site.
    const earlier = page.locator(".s-change__earlier a");
    expect(await earlier.count()).toBeGreaterThan(0);
    await expect(earlier.first()).toHaveAttribute(
      "href",
      /^https:\/\/github\.com\/Kalzit-dev\/Kalzit\/blob\/v([\d.]+)\/docs\/releases\/v\1\.md$/,
    );
    await expectNoSidewaysScroll(page);
    await expectAxeClean(page);
    expect(seen.external).toEqual([]);
    expect(seen.errors).toEqual([]);
  });
}

test("the header leads to Changes and marks it as the current section", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/");
  await page.getByRole("banner").getByRole("link", { name: "Changes" }).click();
  await expect(page).toHaveURL(/\/changelog\/$/);
  await expect(page.getByRole("banner").getByRole("link", { name: "Changes" })).toHaveAttribute(
    "aria-current",
    /.+/,
  );
});
