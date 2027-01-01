import { expect, test } from "@playwright/test";
import {
  chooseTheme,
  expectAxeClean,
  expectNoSidewaysScroll,
  waitForExamples,
  watch,
} from "./support";

/**
 * The foundations pages and the search (board UiSite, frames 7 and 9): every page clean once wide
 * and light in English and once narrow and dark in German, then what each page does.
 */
const PAGES = [
  { en: "/foundations/", de: "/de/grundlagen/", heading: ["Foundations", "Grundlagen"] },
  { en: "/foundations/tokens/", de: "/de/grundlagen/tokens/", heading: ["Tokens", "Tokens"] },
  { en: "/foundations/colors/", de: "/de/grundlagen/farben/", heading: ["Colors", "Farben"] },
  { en: "/foundations/type/", de: "/de/grundlagen/schrift/", heading: ["Type", "Schrift"] },
  {
    en: "/foundations/spacing/",
    de: "/de/grundlagen/abstaende/",
    heading: ["Spacing and sizes", "Abstände und Maße"],
  },
  { en: "/foundations/motion/", de: "/de/grundlagen/bewegung/", heading: ["Motion", "Bewegung"] },
  { en: "/foundations/icons/", de: "/de/grundlagen/icons/", heading: ["Icons", "Icons"] },
] as const;

const RUNS = [
  { locale: "en", width: 1280, theme: "light" },
  { locale: "de", width: 360, theme: "dark" },
] as const;

for (const entry of PAGES) {
  for (const run of RUNS) {
    const path = entry[run.locale];
    test(`${path} at ${run.width}, ${run.theme}: clean`, async ({ page }) => {
      const seen = watch(page);
      await page.setViewportSize({ width: run.width, height: 900 });
      await chooseTheme(page, run.theme);
      await page.goto(path);
      const name = entry.heading[run.locale === "en" ? 0 : 1];
      await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
      await waitForExamples(page);
      await expectNoSidewaysScroll(page);
      await expectAxeClean(page);
      expect(seen.external).toEqual([]);
      expect(seen.errors).toEqual([]);
    });
  }
}

test("the tokens page filters by words and by group, and counts what it shows", async ({
  page,
}) => {
  await page.goto("/foundations/tokens/");
  const count = page.locator("[data-token-count]");
  await expect(count).toContainText(" of ");
  await page.getByRole("searchbox", { name: "Filter tokens" }).fill("z-toast");
  await expect(page.locator("[data-token-row]:visible")).toHaveCount(1);
  await expect(page.locator("#token--z-toast")).toBeVisible();
  await expect(count).toHaveText(/^1 of \d+ tokens shown\.$/);

  await page.getByRole("searchbox", { name: "Filter tokens" }).fill("");
  const layer = page.getByRole("button", { name: "Layer" });
  await layer.click();
  await expect(layer).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("[data-token-section]:visible")).toHaveCount(1);
  await expect(page.getByRole("heading", { level: 2, name: "Layer" })).toBeVisible();

  await page.getByRole("searchbox", { name: "Filter tokens" }).fill("no such token anywhere");
  await expect(page.getByText("No token matches.")).toBeVisible();
});

test("the colors page paints each field with its theme and copies a name", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/foundations/colors/");
  const swatches = page.locator(".s-color__swatch");
  expect(await swatches.count()).toBeGreaterThan(60);
  // Paper's page is warmer than Light's: the fields carry the values of their own theme.
  const backgrounds = await swatches.evaluateAll((list) =>
    list.slice(0, 15).map((element) => getComputedStyle(element).backgroundColor),
  );
  expect(new Set(backgrounds).size).toBeGreaterThan(5);
  await page
    .getByRole("button", { name: /^Copy --accent oklch/ })
    .first()
    .click();
  await expect(page.locator("[data-copy-status]")).toHaveText("--accent copied.");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("--accent");
});

test("Play moves the dot with the token, and at once with less motion", async ({ page }) => {
  await page.goto("/foundations/motion/");
  const track = page.locator("[id='play--duration-normal']");
  await page.getByRole("button", { name: "Play --duration-normal" }).click();
  await expect(track).toHaveAttribute("data-at", "end");
  const duration = await track
    .locator(".s-motion__dot")
    .evaluate((dot) => getComputedStyle(dot).transitionDuration);
  expect(duration).toBe("0.18s");

  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.reload();
  await page.getByRole("button", { name: "Play --duration-normal" }).click();
  const still = await page
    .locator("[id='play--duration-normal'] .s-motion__dot")
    .evaluate((dot) => getComputedStyle(dot).transitionDuration);
  expect(still).toBe("0s");
});

test("the icons page searches, switches sizes, copies the code line and plays", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/foundations/icons/?icon=refresh");
  await expect(page.getByRole("searchbox", { name: "Search icons" })).toHaveValue("refresh");
  const visible = page.locator("[data-icon]:visible");
  await expect(visible.first()).toHaveAttribute("data-icon", /refresh/i);

  await page.getByRole("button", { name: "Play refresh" }).click();
  await expect(page.locator("[data-icon='refresh'] svg[data-play]").first()).toBeAttached();

  await page.getByRole("button", { name: "24 px" }).click();
  await page.getByRole("button", { name: 'Copy <Icon name="refresh" size="xl" />' }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    '<Icon name="refresh" size="xl" />',
  );
  const width = await page
    .locator("[data-icon='refresh'] .s-icon-tile__picture--normal svg")
    .evaluate((svg) => svg.getBoundingClientRect().width);
  expect(width).toBe(24);

  await page.getByRole("searchbox", { name: "Search icons" }).fill("");
  await page.getByRole("button", { name: "12 px" }).click();
  await expect(
    page.getByText("The smallest size exists only for icons with a simpler drawing"),
  ).toBeVisible();
  for (const small of await visible.evaluateAll((list) =>
    list.map((element) => (element as HTMLElement).dataset.small),
  )) {
    expect(small).toBe("true");
  }
});

test.describe("the search", () => {
  test("opens with /, finds by the words of a page and opens the chosen result", async ({
    page,
  }) => {
    const seen = watch(page);
    await page.goto("/");
    // The search is drawn by a script; its shortcut works once its button stands there.
    await expect(page.locator("button[aria-keyshortcuts]")).toBeVisible();
    await page.keyboard.press("/");
    const dialog = page.getByRole("dialog", { name: "Search" });
    await expect(dialog).toBeVisible();
    const field = dialog.getByRole("combobox", { name: "Search the kit" });
    await expect(field).toBeFocused();
    // The ranking by the words of a page is held in the unit tests with fixed entries; here
    // a component's name finds its page and the props that belong to it.
    await field.fill("button");
    const button = dialog.getByRole("option", { name: /^Button\b/ }).first();
    await expect(button).toBeVisible();
    await expect(dialog.getByRole("group", { name: "Props" })).toBeVisible();
    await expectAxeClean(page);

    // The first result is chosen; the arrows move the choice, the focus stays in the field.
    const first = await field.getAttribute("aria-activedescendant");
    await field.press("ArrowDown");
    await expect(field).not.toHaveAttribute("aria-activedescendant", first ?? "");
    await expect(field).toBeFocused();
    const chosen = dialog.locator("[role='option'][aria-selected='true']");
    await expect(chosen).toHaveCount(1);

    // Ctrl+K inside the open dialog stays with the site: the browser's own search does not open.
    const prevented = await field.evaluate((element) => {
      const event = new KeyboardEvent("keydown", {
        key: "k",
        ctrlKey: true,
        bubbles: true,
        cancelable: true,
      });
      element.dispatchEvent(event);
      return event.defaultPrevented;
    });
    expect(prevented).toBe(true);
    await expect(dialog).toBeVisible();

    await button.hover();
    await field.press("Enter");
    await expect(page).toHaveURL(/\/components\/button\/$/);
    expect(seen.external).toEqual([]);
    expect(seen.errors).toEqual([]);
  });

  test("opens with Ctrl+K in German, finds a component, and says when nothing is found", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await chooseTheme(page, "dark");
    await page.goto("/de/");
    await page.keyboard.press("Control+k");
    const dialog = page.getByRole("dialog", { name: "Suchen" });
    const field = dialog.getByRole("combobox", { name: "Im Kit suchen" });
    await expect(field).toBeFocused();
    await field.fill("Table");
    await expect(dialog.getByRole("option", { name: /^Table\b/ }).first()).toBeVisible();
    await expectNoSidewaysScroll(page);
    await expectAxeClean(page);

    await field.fill("xyzzy");
    await expect(dialog.getByRole("status")).toHaveText("Nichts gefunden zu „xyzzy“.");
    await expect(
      dialog.getByRole("link", { name: "Sieh in der Übersicht der Komponenten nach." }),
    ).toHaveAttribute("href", "/de/komponenten/");
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
  });

  test("does not open while typing in a field, and opens from the 404 page", async ({ page }) => {
    await page.goto("/foundations/tokens/");
    const filter = page.getByRole("searchbox", { name: "Filter tokens" });
    await filter.click();
    await page.keyboard.press("/");
    await expect(filter).toHaveValue("/");
    await expect(page.getByRole("dialog")).toHaveCount(0);

    await page.goto("/no-such-page/");
    await page.getByRole("button", { name: "Search the kit" }).click();
    await expect(page.getByRole("dialog", { name: "Search" })).toBeVisible();
  });
});
