import { expect, test } from "@playwright/test";
import {
  chooseTheme,
  expectAxeClean,
  expectNoSidewaysScroll,
  waitForExamples,
  watch,
} from "./support";

const PAGES = [
  { path: "/", heading: "The parts Kalzit is built from" },
  { path: "/de/", heading: "Die Teile, aus denen Kalzit gebaut ist" },
  { path: "/getting-started/", heading: "Getting started" },
  { path: "/de/erste-schritte/", heading: "Erste Schritte" },
  { path: "/components/", heading: "Components" },
  { path: "/de/komponenten/", heading: "Komponenten" },
  { path: "/components/button/", heading: "Button" },
  { path: "/de/komponenten/dialog/", heading: "Dialog" },
  { path: "/components/table/", heading: "Table" },
];

const WIDTHS = [1280, 360];
const THEMES = [
  { choice: "light", ground: "light" },
  { choice: "dark", ground: "dark" },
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
    await page.goto(`/example/home-screen/?lang=de&theme=${theme}`);
    await expect(page.getByRole("button", { name: "Hinzufügen" })).toBeVisible();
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
  await expect(page.getByRole("menuitemradio")).toHaveText([
    "System",
    "Light",
    "Dark",
    "High contrast",
  ]);
  await page.getByRole("menuitemradio", { name: "Dark" }).click();
  const html = page.locator("html");
  await expect(html).toHaveAttribute("data-theme", "dark");
  const example = page.locator('iframe[data-example="home-screen"]').contentFrame();
  await expect(example.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.reload();
  await expect(html).toHaveAttribute("data-theme", "dark");
  await expect(page.getByRole("button", { name: "Theme: Dark" })).toBeVisible();
});

test("a theme stored by the earlier site counts as its light or dark side", async ({ page }) => {
  for (const [stored, choice] of [
    ["paper", "light"],
    ["night", "dark"],
  ]) {
    await page.goto("/getting-started/");
    await page.evaluate(
      (value) => window.localStorage.setItem("kalzit-ui.theme", value),
      stored ?? "",
    );
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-choice", choice ?? "");
  }
});

test("the start page's screen is real: it searches, adds and deletes, in a theme of its own", async ({
  page,
}) => {
  const seen = watch(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await chooseTheme(page, "light");
  await page.goto("/");
  const screen = page.frameLocator('iframe[data-example="home-screen"]');
  const rows = screen.locator("tbody tr");
  await expect(rows).toHaveCount(4);
  await screen.getByRole("button", { name: "Add", exact: true }).click();
  await expect(screen.getByText("Give the data source a name.")).toBeVisible();
  await screen.getByRole("textbox", { name: "Name" }).fill("Traces");
  await screen.getByRole("button", { name: "Add", exact: true }).click();
  await expect(rows).toHaveCount(5);
  await screen.getByRole("searchbox", { name: "Search data sources" }).fill("bill");
  await expect(rows).toHaveCount(1);
  await screen.getByRole("button", { name: "Actions: Billing" }).click();
  await screen.getByRole("menuitem", { name: "Delete" }).click();
  await expect(screen.getByRole("heading", { name: "Nothing found" })).toBeVisible();
  await screen.getByRole("button", { name: "Show all" }).click();
  await expect(rows).toHaveCount(4);
  await expectAxeClean(page);

  // The theme above the screen changes the screen only, and stays when it loads again.
  await page.getByLabel("Theme", { exact: true }).selectOption("night");
  await expect(screen.locator("html")).toHaveAttribute("data-dark", "night");
  await expect(page.locator("html")).toHaveAttribute("data-choice", "light");
  await expectAxeClean(page);
  expect(seen.external).toEqual([]);
  expect(seen.errors).toEqual([]);
});

for (const scheme of ["light", "dark"] as const) {
  test(`High contrast follows the device: ${scheme}, clean`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await chooseTheme(page, "contrast");
    for (const path of ["/", "/components/button/", "/foundations/colors/"]) {
      await page.goto(path);
      await waitForExamples(page);
      const ground = await page.evaluate(
        () => getComputedStyle(document.documentElement).backgroundColor,
      );
      expect(ground).toBe(scheme === "light" ? "oklch(1 0 0)" : "oklch(0 0 0)");
      await expectAxeClean(page);
    }
  });
}

/** Widths where the header, the columns or the options change, and very wide windows. */
for (const width of [320, 768, 896, 1216, 2560]) {
  test(`nothing sticks out or overlaps in the header at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    for (const path of ["/de/", "/de/komponenten/button/", "/de/barrierefreiheit/"]) {
      await page.goto(path);
      await expect(page.getByRole("button", { name: /^Darstellung: / })).toBeVisible();
      await waitForExamples(page);
      await expectNoSidewaysScroll(page);
      const boxes = await page
        .locator(".s-header__inner > *")
        .evaluateAll((parts) =>
          parts
            .map((part) => part.getBoundingClientRect())
            .filter((box) => box.width > 0)
            .map((box) => ({ left: box.left, right: box.right })),
        );
      for (const [at, box] of boxes.entries()) {
        expect(box.right).toBeLessThanOrEqual(width);
        expect(box.left).toBeGreaterThanOrEqual(boxes[at - 1]?.right ?? 0);
      }
    }
  });
}

test("an example that cannot load says so by its frame and loads again with Reload", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  // The example's own code is missing once: its page tells the page around the frame.
  let blocked = 0;
  await page.route(/\/_astro\/HomeScreen\.example\.[^/]+\.js$/, (route) => {
    if (blocked === 0) {
      blocked += 1;
      return route.abort();
    }
    return route.continue();
  });
  await page.goto("/");
  const box = page.locator('[data-example-failed="home-screen"]');
  await expect(box).toBeVisible();
  await expect(box).toContainText("The example couldn’t load.");
  await box.getByRole("button", { name: "Reload" }).click();
  await expect(box).toBeHidden();
  const example = page.locator('iframe[data-example="home-screen"]').contentFrame();
  await expect(example.getByRole("button", { name: "Add", exact: true })).toBeVisible();
  expect(blocked).toBe(1);
});

test("links say where they lead: the other language by name, outside sites as such", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/");
  const language = page.getByRole("link", { name: "Language: Deutsch", exact: true });
  await expect(language).not.toHaveAttribute("lang", /.+/);
  await expect(language.locator('[lang="de"]')).toHaveText("Deutsch");
  await expect(
    page.getByRole("banner").getByRole("link", { name: "GitHub (opens another site)" }),
  ).toBeVisible();
  await expect(
    page.getByRole("contentinfo").getByRole("link", { name: "Privacy (opens another site)" }),
  ).toBeVisible();
  // The licence texts of the faces are on the site itself.
  const license = page.getByRole("contentinfo").getByRole("link", { name: "Newsreader" });
  const response = await page.request.get((await license.getAttribute("href")) ?? "");
  expect(response.status()).toBe(200);
  expect(await response.text()).toContain("SIL OPEN FONT LICENSE");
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
