import type { Locator, Page } from "@playwright/test";
import { OWNER } from "./support/api";
import { openSourceDetails } from "./support/filled-lists";
import { fixGuardClock } from "./support/guard-clock";
import { settle } from "./support/guard-pages";
import { type Language, t } from "./support/i18n";
import { readRouteSeed } from "./support/routeSeed";
import { expect, signIn, test } from "./support/test";
import { SWEEP_PAGES } from "./sweep/pages";

/**
 * Two or three buttons that belong together stand on one line, in German too, whose words are
 * longer (SW-14): the data source's side panel, also while it tests, the form of a new source,
 * the query's head in a panel editor, the inbox page of the self-registration and the entries of
 * the account menu.
 */

test.use({ reducedMotion: "reduce", guardServer: true });
test.beforeEach(async ({ context }) => {
  await fixGuardClock(context);
});

const pageNamed = (name: string) => {
  const one = SWEEP_PAGES.find((each) => each.name === name);
  if (one === undefined) throw new Error(`no sweep page ${name}`);
  return one;
};

/** Signs in as the guard's owner, whose stored language is English, with this one instead. */
async function signInAs(page: Page, language: Language): Promise<void> {
  await page.route(/\/api\/me\/preferences$/, async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    const answer = await route.fetch();
    return route.fulfill({ json: { ...((await answer.json()) as object), language } });
  });
  await signIn(page, OWNER.email, OWNER.password, language);
}

async function open(page: Page, name: string, language: Language): Promise<void> {
  const one = pageNamed(name);
  const { world, extras } = readRouteSeed();
  if (one.signedOut !== true) await signInAs(page, language);
  await one.prepare?.(page, world);
  await page.goto(one.path(world, extras));
  await one.ready(page, world, language);
}

/** Every button of the row stands beside the one before it. */
async function expectOneLine(row: Locator, count: number, message: string): Promise<void> {
  const buttons = row.locator(":scope > .button");
  await expect(buttons, message).toHaveCount(count);
  const boxes = await buttons.evaluateAll((all) =>
    all.map((one) => {
      const { top, bottom } = one.getBoundingClientRect();
      return { text: one.textContent, top, bottom };
    }),
  );
  const first = boxes[0];
  const below = boxes.filter((box) => first !== undefined && box.top >= first.bottom);
  expect(below, message).toEqual([]);
}

for (const language of ["en", "de"] as const satisfies readonly Language[]) {
  test.describe(`rows of buttons in ${language}`, () => {
    test.use({ locale: language === "de" ? "de-DE" : "en-GB" });

    test("the data source's side panel, also while it tests", async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 900 });
      await signInAs(page, language);
      await openSourceDetails(page, readRouteSeed().world, language);
      const row = page.locator(".ds-drawer__actions");
      for (const width of [1280, 1500, 2560]) {
        await page.setViewportSize({ width, height: 900 });
        await settle(page);
        await expectOneLine(row, 3, `${width} px`);
      }
      // The answer of the test never comes: the button says that it runs.
      await page.route(/\/datasources\/[^/]+\/(health|test)/, () => undefined);
      await row.getByRole("button").click();
      await expect(row.locator("[aria-busy=true]")).toBeVisible();
      await expectOneLine(row, 3, "while the test runs");
    });

    test("the form of a new data source", async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 900 });
      await open(page, "new data source form", language);
      await expectOneLine(page.locator(".ds-card__actions"), 3, "1280 px");
    });

    for (const name of ["new panel", "panel editor"]) {
      test(`the query's head: ${name}`, async ({ page }) => {
        await page.setViewportSize({ width: 900, height: 900 });
        await open(page, name, language);
        await expectOneLine(page.locator(".target__actions").first(), 3, "900 px");
      });
    }

    test("the inbox page of the self-registration", async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 900 });
      await open(page, "register: inbox", language);
      const row = page.locator(".access-end__actions");
      await expect(row.locator(".access__wait")).toBeVisible();
      await expectOneLine(row, 2, "1280 px");
    });

    test("the entries of the account menu", async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 900 });
      await open(page, "home", language);
      await page.locator(".user-button").click();
      const items = page.getByRole("menu").getByRole("menuitem");
      await expect(items.last()).toHaveText(t("userMenu.signOutForget", {}, language));
      const heights = await items.evaluateAll((all) =>
        all.map((item) => Math.round(item.getBoundingClientRect().height)),
      );
      expect(new Set(heights).size, heights.join(", ")).toBe(1);
      // The wider menu is not cut by the sidebar.
      const menu = await page.getByRole("menu").boundingBox();
      const reached = await page.evaluate(
        ({ x, y }) => document.elementFromPoint(x, y)?.closest("[role=menu]") !== null,
        { x: (menu?.x ?? 0) + (menu?.width ?? 0) - 6, y: (menu?.y ?? 0) + 20 },
      );
      expect(reached, "the menu's far edge shows").toBe(true);
    });
  });
}
