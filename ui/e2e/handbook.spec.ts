import { seriousViolations } from "./support/axe";
import { judgeAll, measureFocusRings } from "./support/frame-rules";
import { judgeGlitches, measureFieldRings } from "./support/glitch-rules";
import { settle } from "./support/guard-pages";
import { de, t } from "./support/i18n";
import { expect, signInOwner, test } from "./support/test";

// The built-in handbook against the real server and the real bundle (board Handbook.dc.html):
// pages, pictures and the search index are files of the binary, fetched when shown; the search
// runs in the browser and sends nothing to the server.

test("opens from the Help menu and shows a page with its picture, contents and sections", async ({
  page,
}) => {
  await signInOwner(page, "en");
  await page.goto("/");
  await page.getByRole("button", { name: t("shell.top.help") }).click();
  await page.getByRole("menuitem", { name: t("shell.top.handbook") }).click();
  await expect(page).toHaveURL(/\/handbook\/overview$/);
  await expect(page.getByRole("heading", { level: 1, name: "Kalzit user guide" })).toBeVisible();

  await page
    .getByRole("navigation", { name: t("handbook.contents") })
    .getByRole("link", { name: "Explore", exact: true })
    .click();
  await expect(page.getByRole("heading", { level: 1, name: "Explore" })).toBeVisible();
  await expect(page).toHaveTitle("Explore · Handbook · Kalzit");
  // The screenshot is part of the binary and loads.
  const picture = page.getByRole("img", { name: "Explore with a SQL query and a time series" });
  await expect(picture).toBeVisible();
  expect(await picture.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  expect(await seriousViolations(page)).toEqual([]);
});

test("searches in the browser and opens the section of a hit", async ({ page }) => {
  await signInOwner(page, "en");
  const requests: string[] = [];
  page.on("request", (request) => requests.push(request.url()));
  await page.goto("/handbook/overview");
  // The handbook is on screen (its search field with it) before the key, as for a person.
  const field = page.getByRole("combobox", { name: t("handbook.search.label") });
  await expect(field).toBeVisible();
  await page.keyboard.press("/");
  await expect(field).toBeFocused();
  await field.fill("restore drill");
  const results = page.getByRole("listbox", { name: t("handbook.search.results") });
  await expect(results.getByRole("option", { name: /Restore drill/ }).first()).toBeVisible();
  expect(requests.filter((url) => /restore/i.test(url))).toEqual([]);
  await field.press("Enter");
  await expect(page).toHaveURL(/\/handbook\/backup#restore-drill$/);
});

for (const language of ["en", "de"] as const) {
  test.describe(`focus rings beside an article, ${language}`, () => {
    test.use({ locale: language === "de" ? "de-DE" : "en-US" });

    // S-12: the lists scroll and clip where their links begin, and the search field's ring left
    // the magnifier and the key out.
    test("are whole in both lists and round the whole search field", async ({ page }) => {
      await signInOwner(page, language);
      await page.goto("/handbook/data-sources");
      await expect(page.locator(".hb-toc__link").first()).toBeVisible();
      for (const width of [1280, 1500]) {
        await page.setViewportSize({ width, height: 900 });
        await settle(page);
        // A key first: focus from code then shows the ring as Tab does.
        await page.keyboard.press("Tab");
        const lists = ".hb-nav__link, .hb-toc__link";
        const rings = await page.evaluate(measureFocusRings, { focus: lists, max: 200 });
        expect(judgeAll(rings), `${width} px`).toEqual([]);
        // Drawn inside, a ring needs no room of the list, and it is there on every link.
        const ringed = await page.locator(lists).evaluateAll((links) =>
          links
            .filter((link) => link.checkVisibility())
            .map((link) => {
              (link as HTMLElement).focus();
              return getComputedStyle(link).outlineStyle;
            }),
        );
        expect(ringed.length).toBeGreaterThan(20);
        expect(new Set(ringed)).toEqual(new Set(["solid"]));
        const field = await page.evaluate(measureFieldRings, {
          focus: ".combobox-field .input",
          max: 1,
        });
        expect(judgeGlitches(field), `${width} px`).toEqual([]);
        await page.locator(".combobox-field .input").focus();
        await expect(page.locator(".combobox-field .input")).toHaveCSS("outline-style", "solid");
        await page.keyboard.press("Escape");
      }
    });
  });
}

test.describe("in German", () => {
  test.use({ locale: "de-DE" });

  test("follows the language of the interface", async ({ page }) => {
    await signInOwner(page, "de");
    await page.goto("/handbook/explore");
    await expect(page.getByRole("heading", { level: 1, name: "Explore" })).toBeVisible();
    await expect(
      page.getByRole("navigation", { name: de("handbook.onThisPage") }).getByRole("link", {
        name: "Bei null anfangen",
      }),
    ).toBeVisible();
    await expect(page.getByRole("link", { name: de("handbook.readIn.en") })).toBeVisible();
  });
});
