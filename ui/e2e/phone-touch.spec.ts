import type { Locator, Page } from "@playwright/test";
import type { ApiToken, ServiceAccountDetail } from "../src/features/admin/api";
import { OWNER } from "./support/api";
import { SWEEP_STATES } from "./support/glitch-states";
import { fixGuardClock, GUARD_NOW } from "./support/guard-clock";
import { settle } from "./support/guard-pages";
import { type Language, t } from "./support/i18n";
import { readRouteSeed } from "./support/routeSeed";
import { expect, signIn, test } from "./support/test";
import { SWEEP_PAGES } from "./sweep/pages";

/**
 * A phone 360 px wide, as a finger meets it (docs/quality/ui/glitch-triage-089.md, SW-14, SW-19,
 * SW-20 and SW-22): the tables of the service accounts stack instead of scrolling sideways, the
 * views of a panel's options stand whole in their row, and what is small to look at is large
 * enough to hit.
 */

test.use({
  viewport: { width: 360, height: 800 },
  isMobile: true,
  hasTouch: true,
  reducedMotion: "reduce",
  guardServer: true,
});
test.beforeEach(async ({ context }) => {
  await fixGuardClock(context);
});

const DAY = 86_400_000;

const TOKEN: ApiToken = {
  id: "token-1",
  name: "nightly-warehouse-export",
  prefix: "kzt_7f3a91c2",
  expiresAt: GUARD_NOW + 90 * DAY,
  allowedIps: ["2001:db8:85a3:8d3:1319:8a2e:370:7348/128", "10.20.0.0/16"],
  createdAt: GUARD_NOW - 30 * DAY,
  createdByName: "Olga Owner",
  lastUsedAt: GUARD_NOW - DAY,
  lastUsedAddress: "10.20.14.200",
  revokedAt: null,
  revokedByName: null,
};

/** Opens a page of the sweep as the guard's owner, with this language instead of the stored one. */
async function open(page: Page, name: string, language: Language): Promise<void> {
  await page.route(/\/api\/me\/preferences$/, async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    const answer = await route.fetch();
    return route.fulfill({ json: { ...((await answer.json()) as object), language } });
  });
  await signIn(page, OWNER.email, OWNER.password, language);
  const one = SWEEP_PAGES.find((each) => each.name === name);
  if (one === undefined) throw new Error(`no sweep page ${name}`);
  const { world, extras } = readRouteSeed();
  await one.prepare?.(page, world);
  await page.goto(one.path(world, extras));
  await one.ready(page, world, language);
}

/** How far the content of a box runs past it, in pixels. */
const past = (box: Locator) => box.evaluate((one) => one.scrollWidth - one.clientWidth);

const sizes = (all: Locator) =>
  all.evaluateAll((elements) =>
    elements.map((element) => {
      const { width, height } = element.getBoundingClientRect();
      return Math.floor(Math.min(width, height));
    }),
  );

for (const language of ["en", "de"] as const satisfies readonly Language[]) {
  test.describe(`a phone in ${language}`, () => {
    test.use({ locale: language === "de" ? "de-DE" : "en-GB" });

    test("service accounts and their tokens show every column", async ({ page }) => {
      // The seeded account with a token that has everything to say (the guard world keeps none).
      await page.route(/\/service-accounts\/[^/?]+$/, async (route) => {
        if (route.request().method() !== "GET") return route.fallback();
        const answer = await route.fetch();
        const account = (await answer.json()) as ServiceAccountDetail;
        return route.fulfill({ json: { ...account, tokens: [TOKEN] } });
      });
      await open(page, "service accounts", language);
      const list = page.locator(".admin-table-card .table-scroll");
      await expect(list.locator("tbody tr").first()).toBeVisible();
      expect(await past(list.first()), "the accounts").toBeLessThanOrEqual(1);
      const picks = await sizes(page.locator(".admin-table__pick"));
      expect(Math.min(...picks), "the height of a name").toBeGreaterThanOrEqual(44);

      const name = readRouteSeed().extras.serviceAccount ?? "";
      await page.getByRole("button", { name, exact: true }).click();
      const detail = page.getByRole("region", { name, exact: true });
      const title = detail.getByRole("heading", { name, exact: true });
      const close = detail.getByRole("button", {
        name: t("admin.common.close", {}, language),
        exact: true,
      });
      const [at, end] = [await title.boundingBox(), await close.boundingBox()];
      expect(end?.y, "Close stands in the line of the title").toBeLessThan(
        (at?.y ?? 0) + (at?.height ?? 0),
      );

      const tokens = detail.locator(".table-scroll");
      await expect(tokens.getByText(TOKEN.name, { exact: true })).toBeVisible();
      await expect(tokens.getByText(TOKEN.allowedIps[0] ?? "")).toBeVisible();
      expect(await past(tokens), "the tokens").toBeLessThanOrEqual(1);
    });

    test("the views of a panel's options stand whole in their row", async ({ page }) => {
      await open(page, "panel editor", language);
      const views = page.locator(".options-pane__view");
      await views.last().scrollIntoViewIfNeeded();
      await settle(page);
      await expect(views).toHaveCount(3);
      const cut = await views.evaluateAll((all) =>
        all
          .filter((one) => one.scrollWidth > one.clientWidth)
          .map((one) => `${one.textContent}: ${one.scrollWidth} in ${one.clientWidth} px`),
      );
      expect(cut).toEqual([]);
    });

    test("every day of a token's calendar is wide enough for a finger", async ({ page }) => {
      await open(page, "service accounts", language);
      const one = SWEEP_STATES.find((each) => each.name === "token dialog calendar");
      if (one === undefined) throw new Error("no state with the token dialog's calendar");
      await one.open(page, readRouteSeed().world, language);
      const days = page.getByRole("dialog").locator("button.calendar__day");
      expect(Math.min(...(await sizes(days)))).toBeGreaterThanOrEqual(44);
    });
  });
}
