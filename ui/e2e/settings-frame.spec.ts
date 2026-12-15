import type { Page } from "@playwright/test";
import { Api, unique } from "./support/api";
import { t } from "./support/i18n";
import { expect, signIn, signInOwner, test } from "./support/test";

// The frame of Konto and Verwaltung (board SettingsRedesign2, step 1): one entry, the level
// switch, the section list by rights, and the earlier addresses leading to the new ones.

test("Verwaltung: level switch, sections by rights and earlier addresses", {
  tag: "@smoke",
}, async ({ page, browser }) => {
  await signInOwner(page);

  // An earlier address leads to the new one and keeps the setting it pointed to.
  await page.goto("/settings/network#server.public_url");
  await expect(page).toHaveURL(/\/admin\/server\/network#server\.public_url$/);
  const list = page.getByRole("navigation", { name: t("settings.frame.adminNav") });
  await expect(
    list.getByRole("link", { name: t("settings.section.network.label"), exact: true }),
  ).toHaveAttribute("aria-current", "page");
  await expect(page.locator("#settings-section-title")).toBeVisible();

  // The switch opens the organization's level; its groups replace the server's.
  const levels = list.getByRole("radiogroup", { name: t("settings.frame.level.label") });
  await levels.getByRole("radio", { name: t("settings.frame.level.org") }).click();
  await expect(page).toHaveURL(/\/admin\/org\/[\w-]+$/);
  await expect(list.getByText(t("settings.frame.group.orgPeople"))).toBeVisible();
  await expect(list.getByRole("link", { name: t("admin.users.title"), exact: true })).toHaveCount(
    0,
  );

  // An earlier administration address and the account's.
  await page.goto("/admin/members");
  await expect(page).toHaveURL(/\/admin\/org\/members$/);
  await page.goto("/settings/profile");
  await expect(page).toHaveURL(/\/account\/profile$/);
  await expect(
    page.getByRole("navigation", { name: t("settings.frame.accountNav") }),
  ).toBeVisible();

  // A viewer sees no Verwaltung and no server section, only Konto.
  const owner = await Api.owner();
  const viewer = await owner.createMember(unique("Vera Frame"), "viewer");
  await owner.dispose();
  const context = await browser.newContext();
  const other = await context.newPage();
  try {
    await signIn(other, viewer.email, viewer.password);
    const nav = other.getByRole("navigation", { name: t("nav.label") });
    await expect(nav.getByRole("link", { name: t("admin.nav"), exact: true })).toHaveCount(0);
    await other.goto("/admin/server/network");
    await expect(other.getByText(t("admin.forbidden.title"))).toBeVisible();
    await other.goto("/settings");
    await expect(other).toHaveURL(/\/account\/profile$/);
    const account = other.getByRole("navigation", { name: t("settings.frame.accountNav") });
    await expect(
      account.getByRole("link", { name: t("settings.section.profile.label"), exact: true }),
    ).toBeVisible();
    await expect(account.getByRole("radiogroup")).toHaveCount(0);

    // Konto has its own entry in the main navigation, for viewers too.
    await other.goto("/");
    await nav.getByRole("link", { name: t("settings.navAccount"), exact: true }).click();
    await expect(other).toHaveURL(/\/account\/profile$/);
  } finally {
    await context.close();
  }
});

/** A box as the page lays it out, and the box its focus ring takes (outline width and offset). */
async function boxes(page: Page, selector: string) {
  return page
    .locator(selector)
    .first()
    .evaluate((element) => {
      const rect = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      const reach =
        style.outlineStyle === "none"
          ? 0
          : Number.parseFloat(style.outlineWidth) + Number.parseFloat(style.outlineOffset);
      return {
        box: { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom },
        ring: {
          left: rect.left - reach,
          right: rect.right + reach,
          top: rect.top - reach,
          bottom: rect.bottom + reach,
        },
      };
    });
}

function expectInside(
  inner: { left: number; right: number },
  outer: { left: number; right: number },
  what: string,
) {
  expect(inner.left, `${what}: left edge`).toBeGreaterThanOrEqual(outer.left - 0.5);
  expect(inner.right, `${what}: right edge`).toBeLessThanOrEqual(outer.right + 0.5);
}

// The frame uses the width it has (owner decision of 2026-12-15): the switch, the search and the
// section list stay inside their card, the ring of a focused entry inside the scrolling list,
// a click leaves no ring behind, and the selects of a card share one edge.
for (const width of [900, 1280, 1500]) {
  test(`settings frame at ${width} px: search, rings and controls inside their places`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await signInOwner(page);
    for (const path of ["/admin/org/general", "/account/shortcuts"]) {
      await page.goto(path);
      await expect(page.locator("#settings-section-title")).toBeVisible();
      const nav = await boxes(page, ".settings-nav");
      const search = await boxes(page, ".settings-search__field");
      expectInside(search.box, nav.box, `${path}: the search field in its card`);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
        `${path}: no sideways scrolling`,
      ).toBeLessThanOrEqual(width);

      const list = page.locator(".settings-nav__list");
      if (width < 1000) {
        // The frame is narrower than the list and a useful column: the select takes the list's
        // place above the section, which has the whole width.
        await expect(list).toBeHidden();
        await expect(page.locator(".settings-nav__select")).toBeVisible();
        continue;
      }
      await expect(list).toBeVisible();
      await expect(page.locator(".settings-nav__select")).toBeHidden();
      // A click, then a key that scrolls the section: no ring on the entry (the owner's path).
      const target = await list
        .locator(".settings-nav__link:not([aria-current])")
        .first()
        .getAttribute("data-section");
      const other = list.locator(`.settings-nav__link[data-section="${target}"]`);
      await other.click();
      await expect(other).toHaveAttribute("aria-current", "page");
      // The focus goes on from the new section's title, not from the list or the page's body.
      await expect(page.locator(".settings-column h1")).toBeFocused();
      await page.keyboard.press("PageDown");
      expect(
        await page.evaluate(() => document.querySelector(".settings-nav :focus-visible") === null),
        `${path}: a click leaves no focus ring in the list`,
      ).toBe(true);
      expect(
        await page.evaluate(() => {
          const title = document.querySelector(".settings-column h1");
          return title === null ? "" : getComputedStyle(title).outlineStyle;
        }),
        `${path}: the title draws no ring after a key press either`,
      ).toBe("none");
      // From the keyboard the current entry shows its ring, drawn inside the scrolling list.
      await list.locator('[aria-current="page"]').focus();
      await page.keyboard.press("ArrowDown");
      await page.keyboard.press("ArrowUp");
      const focused = await boxes(page, ".settings-nav__list :focus-visible");
      const listBox = await boxes(page, ".settings-nav__list");
      expect(focused.ring.right - focused.ring.left).toBeGreaterThan(0);
      expectInside(focused.ring, listBox.box, `${path}: the focus ring in the list`);
    }

    // The selects of a card beside their text start on one edge.
    await page.goto("/admin/org/general");
    await expect(page.locator(".settings-row .settings-select").first()).toBeVisible();
    // The rows of one card share a parent; per card, the left edges of its selects.
    const edges = await page.locator(".settings-row").evaluateAll((rows) => {
      const cards = new Map<Element | null, number[]>();
      for (const row of rows) {
        const text = row.querySelector(".settings-row__text")?.getBoundingClientRect();
        const select = row.querySelector(".settings-select")?.getBoundingClientRect();
        // Beside the text: the select starts right of it, not under it.
        if (text === undefined || select === undefined || select.left < text.right) continue;
        const card = cards.get(row.parentElement) ?? [];
        card.push(Math.round(select.left));
        cards.set(row.parentElement, card);
      }
      return [...cards.values()];
    });
    const beside = edges.filter((card) => card.length > 1);
    if (width >= 1280) {
      expect(beside.length, "selects beside their text").toBeGreaterThan(0);
    }
    for (const card of beside) {
      expect(new Set(card).size, `selects of a card share one edge: ${card.join(", ")}`).toBe(1);
    }
  });
}
