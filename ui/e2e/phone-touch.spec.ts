import type { Locator, Page } from "@playwright/test";
import type { ApiToken, ServiceAccount } from "../src/features/admin/api";
import { OWNER } from "./support/api";
import { shareBehindText } from "./support/colors";
import { openSourceList, PLUGIN_SOURCE } from "./support/filled-lists";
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
 * enough to hit: the drawer's links, "Forgot password?" and the check box for every data source
 * too (UT-18, UT-22). And a tablet, where the list of saved analyses leaves "Open" out.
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

const ACCOUNT: ServiceAccount = {
  id: "account-1",
  name: "warehouse-export-nightly",
  description: "Exports the figures of the warehouses every night",
  role: "viewer",
  disabled: false,
  activeTokens: 1,
  nextExpiry: TOKEN.expiresAt,
  lastUsedAt: TOKEN.lastUsedAt,
  createdByName: "Olga Owner",
  createdAt: GUARD_NOW - 200 * DAY,
};

/** Answers with an account and a token that have everything to say; the guard world has neither. */
async function openAccounts(page: Page, language: Language): Promise<void> {
  await page.route(/\/api\/orgs\/[^/]+\/service-accounts(\?.*)?$/, (route) =>
    route.fulfill({ json: { items: [ACCOUNT], nextCursor: null } }),
  );
  await page.route(/\/api\/orgs\/[^/]+\/service-accounts\/[^/?]+$/, (route) =>
    route.fulfill({ json: { ...ACCOUNT, tokens: [TOKEN] } }),
  );
  await open(page, "service accounts", language);
}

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
      await openAccounts(page, language);
      const list = page.locator(".admin-table-card .table-scroll");
      await expect(list.locator("tbody tr").first()).toBeVisible();
      expect(await past(list.first()), "the accounts").toBeLessThanOrEqual(1);
      const picks = await sizes(page.locator(".admin-table__pick"));
      expect(Math.min(...picks), "the height of a name").toBeGreaterThanOrEqual(44);

      const { name } = ACCOUNT;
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

    test("alert rules: states wait behind Filter, their touch areas apart", async ({ page }) => {
      await open(page, "alert rules", language);
      const button = page.getByRole("button", { name: t("common.filter.title", {}, language) });
      // One row with the search, and the rules right below it.
      const search = page.getByRole("searchbox", {
        name: t("alerting.rules.search", {}, language),
      });
      const [field, beside] = [await search.boundingBox(), await button.boundingBox()];
      const middle = (box: typeof field) => (box?.y ?? 0) + (box?.height ?? 0) / 2;
      expect(Math.abs(middle(field) - middle(beside))).toBeLessThanOrEqual(2);
      await expect(page.locator(".rule-list__filters")).toHaveCount(0);
      await button.click();
      await settle(page);
      const tags = page.locator(".rule-list__filters .tag--selectable");
      await expect(tags.first()).toBeVisible();
      const [rows, overlaps] = await tags.evaluateAll((all) => {
        // The touch area is the layer around the tag (tag.css), centred on it.
        const areas = all.map((tag) => {
          const box = tag.getBoundingClientRect();
          const layer = getComputedStyle(tag, "::before");
          const [x, y] = [box.left + box.width / 2, box.top + box.height / 2];
          const [w, h] = [Number.parseFloat(layer.width) / 2, Number.parseFloat(layer.height) / 2];
          return { text: tag.textContent, left: x - w, right: x + w, top: y - h, bottom: y + h };
        });
        const found: string[] = [];
        areas.forEach((one, index) => {
          for (const other of areas.slice(index + 1)) {
            const wide = Math.min(one.right, other.right) - Math.max(one.left, other.left);
            const high = Math.min(one.bottom, other.bottom) - Math.max(one.top, other.top);
            if (wide > 0.5 && high > 0.5) {
              found.push(`${one.text} / ${other.text}: ${wide.toFixed(1)} x ${high.toFixed(1)} px`);
            }
          }
        });
        return [new Set(areas.map((area) => Math.round(area.top))).size, found] as const;
      });
      expect(rows).toBeGreaterThan(1);
      expect(overlaps).toEqual([]);

      // The longest state on the button: whole, and the search beside it stays usable.
      const state = t("alerting.state.no_data", {}, language);
      await tags.filter({ hasText: state }).click();
      await page.keyboard.press("Escape");
      const named = page.getByRole("button", {
        name: t("common.filter.named", { name: state }, language),
      });
      await expect(named).toBeVisible();
      await settle(page);
      const cut = await named
        .locator(".truncate")
        .evaluate((one) => one.scrollWidth - one.clientWidth);
      expect(cut).toBeLessThanOrEqual(0);
      const [left, right] = [await search.boundingBox(), await named.boundingBox()];
      expect(left?.width ?? 0).toBeGreaterThanOrEqual(112);
      expect((left?.x ?? 0) + (left?.width ?? 0)).toBeLessThanOrEqual(right?.x ?? 0);
    });

    test("the drawer's links and Forgot password are large enough for a finger", async ({
      page,
    }) => {
      await page.goto("/anmelden/lokal");
      const forgot = page.locator('a[href$="/reset-password"]');
      await expect(forgot).toBeVisible();
      expect(Math.min(...(await sizes(forgot))), "Forgot password?").toBeGreaterThanOrEqual(43);
      // Between the two fields, not over either.
      const fields = await page.locator(".access__form input:visible").evaluateAll((inputs) =>
        inputs.map((input) => {
          const { top, bottom } = input.getBoundingClientRect();
          return { top, bottom };
        }),
      );
      const link = await forgot.boundingBox();
      expect(link?.y ?? 0).toBeGreaterThanOrEqual((fields[0]?.bottom ?? 0) - 1);
      expect((link?.y ?? 0) + (link?.height ?? 0)).toBeLessThanOrEqual((fields[1]?.top ?? 0) + 1);

      await open(page, "saved analyses", language);
      await page.getByRole("button", { name: t("shell.drawer.open", {}, language) }).click();
      const drawer = page.getByRole("dialog", { name: t("shell.drawer.label", {}, language) });
      const links = drawer.locator(".nav-link:visible, .nav-sublink:visible, .shell__pin-add");
      await expect(drawer.locator(".nav-sublink:visible").first()).toBeVisible();
      await expect(drawer.locator(".shell__pin-add")).toBeVisible();
      expect(Math.min(...(await sizes(links)))).toBeGreaterThanOrEqual(44);
    });

    test("forced colors: the drawer's current page is readable", async ({ page }) => {
      await page.emulateMedia({ forcedColors: "active" });
      await open(page, "data sources", language);
      await page.getByRole("button", { name: t("shell.drawer.open", {}, language) }).click();
      const drawer = page.getByRole("dialog", { name: t("shell.drawer.label", {}, language) });
      const here = drawer.locator('.nav-link[aria-current="page"]');
      await expect(here).toHaveCount(1);
      // Its fill is still there between the letters (e2e/support/colors.ts).
      expect(await shareBehindText(here.locator(".nav-link__label"), "Highlight")).toBeGreaterThan(
        0.5,
      );
    });

    test("every data source shown is chosen with one tap, above the rows' own boxes", async ({
      page,
    }) => {
      await open(page, "data sources", language);
      const table = page.locator(".ds-table");
      const all = table.getByRole("checkbox", { name: t("datasources.select.all", {}, language) });
      await expect(all).toBeInViewport({ ratio: 1 });
      const target = table.locator("thead .check-target");
      expect(Math.min(...(await sizes(target)))).toBeGreaterThanOrEqual(44);
      await target.tap();
      const rows = table.locator("tbody").getByRole("checkbox");
      expect(await rows.count()).toBeGreaterThan(1);
      for (const row of await rows.all()) await expect(row).toBeChecked();
      const [head, first] = [await all.boundingBox(), await rows.first().boundingBox()];
      expect(Math.abs((head?.x ?? 0) - (first?.x ?? 99))).toBeLessThanOrEqual(1);
      expect(await past(table), "the list").toBeLessThanOrEqual(1);
    });

    test("the counts of the data sources filter the list with a tap", async ({ page }) => {
      await open(page, "data sources", language);
      // Three of the sources answered slowly, one of them the plugin's.
      await openSourceList(page, readRouteSeed().world, language);
      const text = (key: string) => t(key, {}, language);
      const line = page.getByRole("list", { name: text("datasources.tiles.label") });
      const counts = line.getByRole("button");
      await expect(counts).toHaveCount(3);
      expect(Math.min(...(await sizes(counts)))).toBeGreaterThanOrEqual(44);
      const [first, last] = [await counts.first().boundingBox(), await counts.last().boundingBox()];
      expect(first?.y, "one line").toBe(last?.y);

      const rows = page.locator(".ds-table tbody").getByRole("checkbox");
      const plugin = page.locator(".ds-table tbody tr").filter({ hasText: PLUGIN_SOURCE });
      const all = await rows.count();
      const slow = counts.filter({ hasText: text("datasources.status.slow") });
      await expect(slow).toHaveText(/\b3\b/);
      await slow.tap();
      await expect(slow).toHaveAttribute("aria-pressed", "true");
      await expect(rows).toHaveCount(3);
      await expect(plugin).toBeVisible();

      const down = counts.filter({ hasText: text("datasources.status.unreachable") });
      await down.tap();
      await expect(slow).toHaveAttribute("aria-pressed", "false");
      await expect(down).toHaveAttribute("aria-pressed", "true");
      await expect(plugin).toHaveCount(0);
      await down.tap();
      await expect(down).toHaveAttribute("aria-pressed", "false");
      await expect(rows).toHaveCount(all);
    });

    test("the views of a panel's options stand whole in their row", async ({ page }) => {
      await open(page, "panel editor", language);
      const views = page.locator(".options-pane__filter").getByRole("radio");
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
      await openAccounts(page, language);
      const text = (key: string) => t(key, {}, language);
      const { name } = ACCOUNT;
      await page.getByRole("button", { name, exact: true }).click();
      await page
        .getByRole("region", { name, exact: true })
        .getByRole("button", { name: text("admin.serviceAccounts.createToken") })
        .click();
      const dialog = page.getByRole("dialog");
      // On a phone the choices that do not fit are one select.
      const choice = text("admin.serviceAccounts.pickDate");
      const radio = dialog.getByRole("radio", { name: choice });
      const select = dialog.getByRole("combobox", {
        name: text("admin.serviceAccounts.expiresAfter"),
      });
      await expect(radio.or(select).filter({ visible: true }).first()).toBeVisible();
      if (await radio.isVisible()) {
        await radio.click();
      } else {
        await select.click();
        await page.getByRole("option", { name: choice }).click();
      }
      await dialog
        .getByRole("button", { name: text("serverAdmin.serviceAccounts.pickExpiry") })
        .click();
      const days = dialog.locator("button.calendar__day");
      await expect(days.first()).toBeVisible();
      expect(Math.min(...(await sizes(days)))).toBeGreaterThanOrEqual(44);
    });
  });
}

test.describe("a tablet", () => {
  test.use({ viewport: { width: 950, height: 1180 } });

  test("a saved analysis without its Open button still shows the way in", async ({ page }) => {
    // One of the analyses as somebody sees it who may not query its source.
    await page.route(/\/api\/orgs\/[^/]+\/analyses(\?.*)?$/, async (route) => {
      const answer = await route.fetch();
      const list = (await answer.json()) as { items: { mayQuery: boolean }[] };
      const items = list.items.map((item, at) => (at === 0 ? { ...item, mayQuery: false } : item));
      return route.fulfill({ json: { ...list, items } });
    });
    await open(page, "saved analyses", "en");
    const row = page.locator(".analysis-table tbody tr").first();
    const name = row.locator("a.analysis-row__name");
    await expect(name).toBeVisible();
    await expect(row.locator(".analysis-table__open")).toBeHidden();
    await expect(name).toHaveCSS("text-decoration-line", "underline");
    // Why it cannot be changed: in short in the row, whole at the name.
    await expect(row.getByText(t("analyses.list.noQueryRight"))).toBeVisible();
    await expect(name).toHaveAttribute("title", /You cannot change it/);

    // With the button, on a card (820 px) or in a wide list, the name looks as everywhere.
    for (const width of [820, 1180]) {
      await page.setViewportSize({ width, height: 1180 });
      await expect(row.locator(".analysis-table__open"), `${width} px`).toBeVisible();
      await expect(name).toHaveCSS("text-decoration-line", "none");
    }
  });
});
