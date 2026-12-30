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

// An editor reads the members without managing them (owner decision of 2026-12-19, #618 review
// L6): an entry of its own in the main navigation, the read page with no invite, edit or remove
// actions, and the server refusing those writes; no trail leads into Verwaltung.
test("an editor with users:read opens Members to read from the navigation", {
  tag: "@smoke",
}, async ({ page }) => {
  const owner = await Api.owner();
  const editor = await owner.createMember(unique("Edda Reader"), "editor");
  const viewer = await owner.createMember(unique("Vito Reader"), "viewer");
  await owner.dispose();

  await signIn(page, editor.email, editor.password);
  const nav = page.getByRole("navigation", { name: t("nav.label") });
  await expect(nav.getByRole("link", { name: t("admin.nav"), exact: true })).toHaveCount(0);
  await nav.getByRole("link", { name: t("nav.members"), exact: true }).click();
  await expect(page).toHaveURL(/\/members$/);
  const main = page.locator("#main");
  await expect(
    main.getByRole("heading", { level: 1, name: t("admin.members.title") }),
  ).toBeVisible();
  await expect(main.getByText(viewer.email)).toBeVisible();
  // Read-only: nothing to invite, add, change or remove.
  for (const action of ["admin.members.add", "admin.invitations.invite"]) {
    await expect(main.getByRole("button", { name: t(action) })).toHaveCount(0);
  }
  await expect(
    main.getByRole("button", { name: t("admin.members.removeNamed", { name: viewer.name }) }),
  ).toHaveCount(0);
  await expect(main.getByRole("combobox")).toHaveCount(0);
  // Teams to read, as the second tab.
  await main.getByRole("link", { name: t("admin.teams.title"), exact: true }).click();
  await expect(page).toHaveURL(/\/teams$/);
  // The administration's address of Members leads to the read page.
  await page.goto("/admin/org/members");
  await expect(page).toHaveURL(/\/members$/);
  // A section of Verwaltung says "No access", with no trail into Verwaltung.
  await page.goto("/admin/org/roles");
  await expect(page.getByText(t("admin.forbidden.title"))).toBeVisible();
  await expect(page.getByRole("navigation", { name: t("shell.breadcrumbs") })).toHaveCount(0);

  // The server refuses the writes the page does not offer.
  const api = await Api.signIn(editor.email, editor.password);
  try {
    const invite = await api.context.post(`/api/orgs/${api.orgId}/invitations`, {
      data: { email: `${unique("nobody")}@kalzit.test`, role: "viewer" },
    });
    expect(invite.status()).toBe(403);
    const change = await api.context.patch(`/api/orgs/${api.orgId}/members/${viewer.id}`, {
      data: { role: "editor" },
    });
    expect(change.status()).toBe(403);
    const remove = await api.context.delete(`/api/orgs/${api.orgId}/members/${viewer.id}`);
    expect(remove.status()).toBe(403);
  } finally {
    await api.dispose();
  }

  // A viewer does not read the members: no entry.
  await page.context().clearCookies();
  await signIn(page, viewer.email, viewer.password);
  await expect(nav.getByRole("link", { name: t("nav.members"), exact: true })).toHaveCount(0);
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
      const search = await boxes(page, ".settings-search .combobox-field");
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
      // A key press after the click is keyboard use: the title may show the neutral ring, whole.
      const title = await boxes(page, ".settings-column h1");
      const column = await boxes(page, "#main");
      expectInside(title.ring, column.box, `${path}: the title's ring stays whole`);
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
    await expect(
      page.locator(".setting-row--field .select, .setting-row--field select").first(),
    ).toBeVisible();
    // The rows of one card share a parent; per card, the left edges of its selects.
    const edges = await page.locator(".setting-row--field").evaluateAll((rows) => {
      const cards = new Map<Element | null, number[]>();
      for (const row of rows) {
        const text = row.querySelector(".setting-row__text")?.getBoundingClientRect();
        const select = row.querySelector(".setting-row__control")?.getBoundingClientRect();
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

// The extra Konto row made the navigation taller than the sidebar at 1280 x 800 with Explore open,
// and "Dashboard anheften" was cut at its foot. The first-steps card gives way instead (owner
// decision of 2026-12-16): on Start it shows in full while there is room and folds to one line
// when there is not; beside every other page it is one line until it is opened (design pass D1-14).
test("a sidebar short of height keeps the whole navigation; first steps fold to one line, off Start always", async ({
  page,
}) => {
  // A fresh organization, so its owner has first steps to take.
  const owner = await Api.owner();
  const name = unique("Fiona Steps");
  const member = {
    name,
    email: `${name.toLowerCase().replace(/[^a-z0-9]+/g, ".")}@kalzit.test`,
    password: `pw-${Math.random().toString(36).slice(2)}-e2e`,
  };
  const user = await owner.context.post("/api/admin/users", { data: member });
  expect(user.ok(), await user.text()).toBe(true);
  const userId = ((await user.json()) as { id: string }).id;
  const org = await owner.context.post("/api/admin/orgs", {
    data: { name: unique("Erste Schritte"), ownerUserId: userId },
  });
  expect(org.ok(), await org.text()).toBe(true);
  await owner.dispose();

  await page.setViewportSize({ width: 1280, height: 700 });
  await signIn(page, member.email, member.password);
  await page.goto("/");
  const steps = page.getByRole("region", { name: t("shell.setup.title") });
  await expect(steps).toBeVisible();
  const unfold = steps.getByRole("button", { name: new RegExp(`^${t("shell.setup.title")}`) });
  await expect(unfold).toHaveAttribute("aria-expanded", "false");

  const nav = page.getByRole("navigation", { name: t("nav.label") });
  const pin = nav.getByRole("button", { name: t("shell.pins.add") });
  await expect(pin).toBeVisible();
  const scrolls = await nav.evaluate((element) => element.scrollHeight - element.clientHeight);
  expect(scrolls, "the navigation does not scroll").toBeLessThanOrEqual(0);
  const pinBox = await pin.boundingBox();
  const navBox = await nav.boundingBox();
  expect(pinBox).not.toBeNull();
  expect(navBox).not.toBeNull();
  if (pinBox !== null && navBox !== null) {
    expect(pinBox.y + pinBox.height, "Pin dashboard inside the navigation").toBeLessThanOrEqual(
      navBox.y + navBox.height + 0.5,
    );
  }

  // A higher window gives the full card its room back; a lower one folds it again.
  await page.setViewportSize({ width: 1280, height: 1000 });
  await expect(steps.getByRole("list")).toBeVisible();
  await expect(unfold).toHaveCount(0);
  // Beside any other page it is one line, whatever the room.
  await page.goto("/dashboards");
  await expect(unfold).toHaveAttribute("aria-expanded", "false");
  await page.goto("/");
  await expect(steps.getByRole("list")).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 700 });
  await expect(unfold).toHaveAttribute("aria-expanded", "false");

  // A click opens the card again; its own button folds it back; the close works in both forms.
  await unfold.click();
  await expect(steps.getByRole("list")).toBeVisible();
  await steps.getByRole("button", { name: t("shell.setup.fold") }).click();
  await expect(unfold).toHaveAttribute("aria-expanded", "false");
  await steps.getByRole("button", { name: t("shell.setup.dismiss") }).click();
  await expect(steps).toHaveCount(0);
});

// Final UI run FR-6 and FR-5: a section low in the list opens with its entry in view, and on a
// wide screen the section's column stands right beside the list (owner decision of 2026-12-21),
// not centred in the room with a band between them.
test("the current entry in view, and the column beside the list on a wide screen", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await signInOwner(page);
  await page.goto("/admin/server/about");
  await expect(page.locator("#settings-section-title")).toBeVisible();
  const current = page.locator('.settings-nav__list [aria-current="page"]');
  await expect(current).toBeVisible();
  await expect
    .poll(async () => {
      const entry = await boxes(page, '.settings-nav__list [aria-current="page"]');
      const list = await boxes(page, ".settings-nav__list");
      return entry.box.top >= list.box.top - 0.5 && entry.box.bottom <= list.box.bottom + 0.5;
    }, "the current entry lies inside the scrolled list")
    .toBe(true);

  await page.setViewportSize({ width: 3440, height: 1440 });
  await page.goto("/admin/org/general");
  await expect(page.locator("#settings-section-title")).toBeVisible();
  const nav = await boxes(page, ".settings-nav");
  const column = await boxes(page, ".settings-column");
  const gap = column.box.left - nav.box.right;
  expect(gap, "the column starts right after the list").toBeGreaterThanOrEqual(0);
  expect(gap, "no band between the list and the column").toBeLessThanOrEqual(48);
});

// Board frame 13: on a phone the list and the section are two pages.
test("on a phone the list is a page, and a section leads back to it", { tag: "@smoke" }, async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await signInOwner(page);
  await page.goto("/admin");
  const nav = page.getByRole("navigation", { name: t("settings.frame.adminNav") });
  await nav.getByRole("radio", { name: t("settings.frame.level.server") }).click();
  await expect(page).toHaveURL(/\/admin\/server$/);
  const entry = nav.getByRole("link", { name: t("settings.section.network.label"), exact: true });
  expect((await entry.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
  await entry.click();
  await expect(page).toHaveURL(/\/admin\/server\/network$/);
  await expect(nav).toHaveCount(0);
  const back = page.getByRole("link", {
    name: t("settings.frame.back", { name: t("settings.frame.level.server") }),
  });
  expect((await back.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
  await back.click();
  // Back at the entry one came from, not at the top of the list.
  await expect(entry).toBeFocused();
  await expect(entry).toBeInViewport({ ratio: 1 });
  // The browser's Back leads to the same place.
  await entry.click();
  await expect(back).toBeVisible();
  await page.goBack();
  await expect(entry).toBeFocused();
  await expect(entry).toBeInViewport({ ratio: 1 });

  // A page's actions stay at the lower edge of the window, whole and in reach.
  await page.goto("/admin/org/teams");
  const bar = page.getByRole("region", { name: t("settings.frame.actions") });
  await expect(bar).toBeInViewport({ ratio: 1 });
  const box = await bar.boundingBox();
  expect(Math.round((box?.y ?? 0) + (box?.height ?? 0))).toBe(780);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
    "no sideways scrolling",
  ).toBeLessThanOrEqual(360);
});
