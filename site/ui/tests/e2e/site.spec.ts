import { expect, test } from "@playwright/test";
import {
  chooseTheme,
  expectAxeClean,
  expectNoSidewaysScroll,
  waitForExamples,
  watch,
} from "./support";

const PAGES = [
  { path: "/", heading: "The parts Kalzit is built from." },
  { path: "/de/", heading: "Die Teile, aus denen Kalzit gebaut ist." },
  { path: "/getting-started/", heading: "Getting started" },
  { path: "/de/erste-schritte/", heading: "Erste Schritte" },
  { path: "/components/", heading: "Components" },
  { path: "/de/komponenten/", heading: "Komponenten" },
];

const WIDTHS = [1280, 360];
const THEMES = [
  { choice: "light", ground: "light" },
  { choice: "night", ground: "dark" },
];

for (const width of WIDTHS) {
  for (const theme of THEMES) {
    for (const { path, heading } of PAGES) {
      test(`${path} at ${width}, ${theme.choice}: loads nothing from outside, clean`, async ({
        page,
      }) => {
        const seen = watch(page);
        await page.setViewportSize({ width, height: 900 });
        await chooseTheme(page, theme.choice);
        await page.goto(path);
        await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
        await expect(page.locator("html")).toHaveAttribute("data-choice", theme.choice);
        const scheme = await page.evaluate(
          () => getComputedStyle(document.documentElement).colorScheme,
        );
        expect(scheme).toBe(theme.ground);
        await waitForExamples(page);
        await expectNoSidewaysScroll(page);
        await expectAxeClean(page);
        expect(seen.external).toEqual([]);
        expect(seen.errors).toEqual([]);
      });
    }
  }
}

test("a live example page renders the real components, clean in light and dark", async ({
  page,
}) => {
  for (const theme of ["light", "night"]) {
    const seen = watch(page);
    await page.goto(`/example/home-actions/?lang=de&theme=${theme}`);
    await expect(page.getByRole("button", { name: "Speichern" })).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("lang", "de");
    await expect(page.locator("html")).toHaveAttribute("data-choice", theme);
    await expectAxeClean(page);
    expect(seen.external).toEqual([]);
    expect(seen.errors).toEqual([]);
  }
});

test("the theme menu applies a choice to the page and its examples, and keeps it", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/");
  await waitForExamples(page);
  await page.getByRole("button", { name: /^Theme: / }).click();
  await page.getByRole("menuitemradio", { name: "Night" }).click();
  const html = page.locator("html");
  await expect(html).toHaveAttribute("data-theme", "dark");
  await expect(html).toHaveAttribute("data-dark", "night");
  const example = page.locator('iframe[data-example="home-actions"]').contentFrame();
  await expect(example.locator("html")).toHaveAttribute("data-dark", "night");
  // A frame with its own theme keeps it.
  const own = page
    .locator('iframe[data-example="home-theme"][data-own-theme="paper"]')
    .contentFrame();
  await expect(own.locator("html")).toHaveAttribute("data-light", "paper");
  await page.reload();
  await expect(html).toHaveAttribute("data-dark", "night");
  await expect(page.getByRole("button", { name: "Theme: Night" })).toBeVisible();
});

test("the language switch leads to the same page in the other language", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/getting-started/");
  await page.getByRole("link", { name: "Language: Deutsch" }).click();
  await expect(page).toHaveURL(/\/de\/erste-schritte\/$/);
  await page.getByRole("link", { name: "Sprache: English" }).click();
  await expect(page).toHaveURL(/\/getting-started\/$/);
});

test("on a phone the navigation opens in a drawer and closes with Escape", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto("/getting-started/");
  const menu = page.getByRole("button", { name: "Menu" });
  await menu.click();
  const drawer = page.getByRole("dialog", { name: "Kalzit UI" });
  await expect(drawer).toBeVisible();
  await expect(drawer.getByRole("link", { name: "Components" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(drawer).toBeHidden();
  await expect(menu).toBeFocused();
});

test("an unknown address shows 404 in the language of the path", async ({ page }) => {
  await page.goto("/no-such-page/");
  await expect(
    page.getByRole("heading", { level: 1, name: "This page doesn’t exist." }),
  ).toBeVisible();
  await page.goto("/de/keine-seite/");
  await expect(
    page.getByRole("heading", { level: 1, name: "Diese Seite gibt es nicht." }),
  ).toBeVisible();
});
