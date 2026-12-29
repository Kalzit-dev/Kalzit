import type { Page } from "@playwright/test";
import { Api, regionDashboard, unique } from "./support/api";
import { type Language, t } from "./support/i18n";
import { expectPhoneClean } from "./support/phoneClean";
import { selectList, selectOption } from "./support/select";
import { expect, signInOwner, test } from "./support/test";

/**
 * The dashboards list on a phone (docs/quality/ui/mobile-2026-12, M-7 and D5): the header, one row
 * with the folder select, the Filter button and "…", then the list, with the first dashboard on
 * the first screen, however many folders there are.
 */

const PHONES = [
  { width: 360, height: 780 },
  { width: 390, height: 844 },
] as const;

interface Seed {
  /** A folder with a long name, inside another with a long name. */
  outer: string;
  inner: string;
  innerId: string;
  /** A dashboard in the inner folder, with a tag of its own. */
  title: string;
  tag: string;
}

async function seedFolders(sourceId: string): Promise<Seed> {
  const owner = await Api.owner();
  const org = `/api/orgs/${owner.orgId}`;
  const folder = async (name: string, parentId: string | null) => {
    const answer = await owner.context.post(`${org}/folders`, { data: { name, parentId } });
    expect(answer.ok(), await answer.text()).toBe(true);
    return ((await answer.json()) as { id: string }).id;
  };
  const outer = unique("Kundenservice und Rücksendungen Deutschland");
  const inner = unique("Kundenzufriedenheit nach Kanal und Quartal");
  const innerId = await folder(inner, await folder(outer, null));
  const title = unique("Bestellungen");
  const tag = unique("quartal").toLowerCase();
  const created = await owner.context.post(`${org}/dashboards`, {
    data: { folderId: innerId, model: { ...regionDashboard(title, sourceId), tags: [tag] } },
  });
  expect(created.ok(), await created.text()).toBe(true);
  await owner.dispose();
  return { outer, inner, innerId, title, tag };
}

const place = (page: Page, language: Language) =>
  page.getByRole("combobox", { name: t("dashboards.place.label", {}, language), exact: true });
const filterButton = (page: Page, count: number, language: Language) =>
  page.getByRole("button", {
    name:
      count === 0
        ? t("common.filter.title", {}, language)
        : t("common.filter.count", { count }, language),
    exact: true,
  });

/** The first dashboard of the list lies on the first screen, its row's name and all. */
async function expectFirstOnScreen(page: Page): Promise<void> {
  const first = page.locator(".dashboard-row__link").first();
  await expect(first).toBeVisible();
  const box = await first.boundingBox();
  const height = page.viewportSize()?.height ?? 0;
  expect((box?.y ?? height) + (box?.height ?? 0)).toBeLessThan(height * 0.75);
}

/** The select, the button and "…" stand in one row. */
async function expectOneRow(page: Page): Promise<void> {
  const middles = await page.locator(".dashboards-phone-bar").evaluate((bar) =>
    [...bar.children]
      .map((child) => child.getBoundingClientRect())
      .filter((box) => box.width > 0 && box.height > 0)
      .map((box) => box.top + box.height / 2),
  );
  expect(middles.length).toBeGreaterThanOrEqual(2);
  expect(Math.max(...middles) - Math.min(...middles)).toBeLessThanOrEqual(1);
}

/**
 * Every dashboard is one calm row: the star before the title and "…" after it at the same height,
 * nothing on a line of its own, and rows without tags and long texts all as tall as each other.
 */
async function expectCalmRows(page: Page): Promise<void> {
  const rows = await page.locator(".dashboard-row").evaluateAll((all) =>
    all.map((row) => {
      const middle = (selector: string) => {
        const box = row.querySelector(selector)?.getBoundingClientRect();
        return box === undefined ? Number.NaN : box.top + box.height / 2;
      };
      const star = row.querySelector(".dashboard-star")?.getBoundingClientRect();
      const title = row.querySelector(".dashboard-row__link")?.getBoundingClientRect();
      return {
        height: row.getBoundingClientRect().height,
        apart: Math.abs(middle(".dashboard-star") - middle(".dashboard-more")),
        starBefore: (star?.right ?? 1) <= (title?.left ?? 0),
        plain:
          row.querySelector(".dashboard-tag") === null &&
          (row.querySelector(".dashboard-row__title")?.getBoundingClientRect().height ?? 0) < 30 &&
          (row.querySelector(".dashboard-row__folder")?.textContent ?? "") === "",
      };
    }),
  );
  expect(rows.length).toBeGreaterThan(0);
  for (const row of rows) {
    expect(row.apart).toBeLessThanOrEqual(1);
    expect(row.starBefore).toBe(true);
  }
  const plain = rows.filter((row) => row.plain).map((row) => row.height);
  expect(plain.length).toBeGreaterThan(1);
  expect(Math.max(...plain)).toBeLessThanOrEqual(64);
  expect(Math.max(...plain) - Math.min(...plain)).toBeLessThanOrEqual(2);
}

for (const viewport of PHONES) {
  for (const language of ["en", "de"] as const) {
    test.describe(language, () => {
      // The sign-in page follows the browser's language.
      test.use({ locale: language === "de" ? "de-DE" : "en-US" });

      test(`the list comes first at ${viewport.width} px in ${language}`, {
        tag: viewport.width === 360 && language === "de" ? "@smoke" : [],
      }, async ({ page, world }) => {
        const seed = await seedFolders(world.sourceId);
        await page.setViewportSize(viewport);
        await signInOwner(page, language);
        await page.goto("/dashboards");
        await expectFirstOnScreen(page);
        await expectOneRow(page);
        await expectCalmRows(page);
        await expectPhoneClean(page, viewport.width);

        // The folder, by its path; its name stands in full above the list.
        await selectOption(place(page, language), `folder:${seed.innerId}`);
        await expect(page).toHaveURL(new RegExp(`folder=${seed.innerId}`));
        await expect(
          page.getByRole("heading", { level: 2, name: seed.inner, exact: true }),
        ).toBeVisible();
        await expect(page.getByRole("link", { name: seed.title, exact: true })).toBeVisible();
        await expectFirstOnScreen(page);
        await expectOneRow(page);
        await expectPhoneClean(page, viewport.width);

        // Search and tag in the sheet; the button counts them, the sheet clears them.
        await filterButton(page, 0, language).click();
        const sheet = page.getByRole("dialog", { name: t("common.filter.title", {}, language) });
        await selectOption(
          sheet.getByRole("combobox", { name: t("dashboards.tags.label", {}, language) }),
          seed.tag,
        );
        await sheet
          .getByRole("searchbox", { name: t("dashboards.search", {}, language) })
          .fill("Bestell");
        await expect(page).toHaveURL(/q=Bestell/);
        await expectPhoneClean(page, viewport.width);
        await page.keyboard.press("Escape");
        await expect(sheet).toHaveCount(0);
        await expect(filterButton(page, 2, language)).toBeFocused();
        await expectOneRow(page);
        await expect(page.getByRole("link", { name: seed.title, exact: true })).toBeVisible();
        await filterButton(page, 2, language).click();
        await sheet
          .getByRole("button", { name: t("common.filter.reset", {}, language), exact: true })
          .click();
        await expect(page).not.toHaveURL(/q=|tag=/);
        await expect(filterButton(page, 0, language)).toBeFocused();
      });
    });
  }
}

test("by keyboard alone: a folder from the select, then the folder's actions", async ({
  page,
  world,
}) => {
  const seed = await seedFolders(world.sourceId);
  await page.setViewportSize(PHONES[0]);
  await signInOwner(page);
  await page.goto(`/dashboards?folder=${seed.innerId}`);
  await expect(page.getByRole("link", { name: seed.title, exact: true })).toBeVisible();
  await place(page, "en").focus();
  await page.keyboard.press("Tab");
  await expect(filterButton(page, 0, "en")).toBeFocused();
  await page.keyboard.press("Tab");
  const actions = page.getByRole("button", { name: t("dashboards.folders.menu"), exact: true });
  await expect(actions).toBeFocused();
  await page.keyboard.press("Enter");
  const menu = page.getByRole("menu", { name: t("dashboards.folders.menu") });
  for (const key of [
    "dashboards.folders.new",
    "dashboards.folders.edit",
    "dashboards.access",
    "dashboards.team.ownerButton",
    "dashboards.folders.delete",
  ]) {
    await expect(menu.getByRole("menuitem", { name: t(key), exact: true })).toBeVisible();
  }
  await expect(
    menu.getByRole("menuitemcheckbox", { name: t("dashboards.folders.restrict") }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(actions).toBeFocused();

  // Typing in the long list finds the place; Enter opens it.
  await place(page, "en").focus();
  await page.keyboard.press("Enter");
  await page.keyboard.type(t("dashboards.views.starred"));
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/view=starred/);
  await expect(place(page, "en")).toBeFocused();
});

test("a viewer reaches every place and filter, without actions of others", async ({
  pageAs,
  world,
}) => {
  const seed = await seedFolders(world.sourceId);
  const owner = await Api.owner();
  const viewer = await owner.createMember(unique("Vera Viewer"), "viewer");
  await owner.dispose();
  const page = await pageAs(viewer.email, viewer.password, { viewport: PHONES[0] });
  await page.goto("/dashboards");
  await expectFirstOnScreen(page);
  await expectOneRow(page);
  await expect(page.getByRole("button", { name: t("dashboards.folders.menu") })).toHaveCount(0);
  const list = await selectList(place(page, "en"));
  for (const key of ["dashboards.views.starred", "playlists.title", "libraryPanels.title"]) {
    await expect(list.getByRole("option", { name: new RegExp(`^${t(key)}`) })).toBeVisible();
  }
  await expect(list.getByRole("option", { name: t("dashboards.trash.link") })).toHaveCount(0);
  // A folder is named by its path.
  await expect(
    list.getByRole("option", { name: new RegExp(`^${seed.outer} / ${seed.inner}`) }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await selectOption(place(page, "en"), `folder:${seed.innerId}`);
  await expect(page.getByRole("link", { name: seed.title, exact: true })).toBeVisible();
  await expectPhoneClean(page, 360);
  // Another page: the select is gone with the choice, so no helper that waits for it to close.
  await (await selectList(place(page, "en"))).locator('[data-value="page:playlists"]').click();
  await expect(page).toHaveURL(/\/dashboards\/playlists$/);
});

test("from 48rem on the side column and the row of filters stay", async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 1024 });
  await signInOwner(page);
  await page.goto("/dashboards");
  await expect(
    page.getByRole("navigation", { name: t("dashboards.views.label"), exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("searchbox", { name: t("dashboards.search") })).toBeVisible();
  await expect(place(page, "en")).toHaveCount(0);
  await expect(filterButton(page, 0, "en")).toHaveCount(0);
});
