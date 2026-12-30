import type { Page } from "@playwright/test";
import { Api, unique } from "./support/api";
import { t } from "./support/i18n";
import { expect, signInOwner, test } from "./support/test";

/**
 * The dashboards page as cards uses the whole width of the main area: a wide monitor shows more
 * cards per row instead of an empty half (owner decision of 29 Dec 2026). A card keeps about the
 * size it has beside the capped list, the list keeps the content width, and nothing but the
 * page's actions moves when the display changes.
 */

const DASHBOARDS = 10;
/** The widest a card may get: what two cards share in the list's column, and a little. */
const CARD_MAX = 448;
/** The narrowest: `--size-preview`. */
const CARD_MIN = 288;
/** `--content-max-width`. */
const CONTENT_MAX = 1152;

test.use({ reducedMotion: "reduce" });

let folderId = "";
let firstTitle = "";
const dashboardIds: string[] = [];

test.beforeAll(async () => {
  const owner = await Api.owner();
  const org = (path: string) => `/api/orgs/${owner.orgId}${path}`;
  const created = async (path: string, data: Record<string, unknown>) => {
    const answer = await owner.context.post(org(path), { data });
    expect(answer.ok(), await answer.text()).toBe(true);
    return ((await answer.json()) as { id: string }).id;
  };
  folderId = await created("/folders", { name: unique("Card widths"), parentId: null });
  firstTitle = unique("Card");
  for (let index = 0; index < DASHBOARDS; index += 1) {
    dashboardIds.push(
      await created("/dashboards", {
        folderId,
        model: {
          schemaVersion: 1,
          title: index === 0 ? firstTitle : unique("Filler"),
          timeRange: { from: "now-6h", to: "now" },
          panels: [],
        },
      }),
    );
  }
  await owner.dispose();
});

test.afterAll(async () => {
  const owner = await Api.owner();
  for (const id of dashboardIds) await owner.trashDashboard(id);
  const folder = await owner.context.delete(`/api/orgs/${owner.orgId}/folders/${folderId}`);
  expect(folder.ok(), await folder.text()).toBe(true);
  await owner.dispose();
});

async function openFolder(page: Page, width: number): Promise<void> {
  await page.setViewportSize({ width, height: width > 1280 ? 1440 : 800 });
  await signInOwner(page);
  await page.goto(`/dashboards?folder=${folderId}`);
  await expect(page.locator(".dashboard-row")).toHaveCount(DASHBOARDS);
}

const display = (page: Page, name: "list" | "tiles") =>
  page
    .getByRole("radiogroup", { name: t("dashboards.display.label") })
    .getByRole("radio", { name: t(`dashboards.display.${name}`) });

async function showCards(page: Page): Promise<void> {
  await display(page, "tiles").click();
  await expect(page.locator(".dashboard-tile")).toHaveCount(DASHBOARDS);
}

/** Where a part of the page stands, in whole pixels. */
async function box(page: Page, selector: string) {
  const found = await page.locator(selector).first().boundingBox();
  if (found === null) throw new Error(`${selector} is not shown`);
  return {
    left: Math.round(found.x),
    top: Math.round(found.y),
    right: Math.round(found.x + found.width),
    width: Math.round(found.width),
  };
}

/** What stays in place when the display changes: all but the page's actions. */
async function steadyParts(page: Page) {
  // The heading's box fills the row up to the actions; its words stand at its start.
  const { left, top } = await box(page, ".page__header h1");
  return {
    title: { left, top },
    side: await box(page, ".dashboards-side"),
    toolbar: await box(page, ".dashboards-toolbar"),
    display: await box(page, ".dashboards-display"),
  };
}

/** How far the main area could scroll sideways. */
const sideways = (page: Page) =>
  page.locator(".shell__main").evaluate((main) => main.scrollWidth - main.clientWidth);

for (const { width, inRow } of [
  { width: 1280, inRow: 2 },
  { width: 2560, inRow: 5 },
  { width: 3440, inRow: 7 },
]) {
  test(`at ${width} px cards fill the main area, ${inRow} in a row, and the list stays capped`, async ({
    page,
  }) => {
    await openFolder(page, width);
    expect((await box(page, ".page")).width).toBeLessThanOrEqual(CONTENT_MAX);
    expect(await sideways(page)).toBeLessThanOrEqual(0);
    const withList = await steadyParts(page);

    await showCards(page);
    expect(await steadyParts(page), "nothing but the actions moves").toEqual(withList);
    expect(await sideways(page)).toBeLessThanOrEqual(0);

    const cards = await page.locator(".dashboard-tile").evaluateAll((all) =>
      all.map((card) => {
        const { top, width: cardWidth } = card.getBoundingClientRect();
        return { top: Math.round(top), width: cardWidth };
      }),
    );
    expect(cards.filter((card) => card.top === cards[0]?.top)).toHaveLength(inRow);
    // The last row, which is not full, included.
    for (const card of cards) {
      expect(card.width).toBeGreaterThanOrEqual(CARD_MIN);
      expect(card.width).toBeLessThanOrEqual(CARD_MAX);
    }

    // The cards end with the main area's content, and the page's actions stand at that end.
    const content = await box(page, ".shell__content");
    const grid = await box(page, ".dashboard-tiles");
    const actions = await box(page, ".page__actions");
    expect(Math.abs(grid.right - content.right)).toBeLessThanOrEqual(1);
    expect(Math.abs(actions.right - grid.right)).toBeLessThanOrEqual(1);

    await display(page, "list").click();
    await expect(page.locator(".dashboard-row")).toHaveCount(DASHBOARDS);
    expect((await box(page, ".page")).width).toBeLessThanOrEqual(CONTENT_MAX);
    expect(await steadyParts(page)).toEqual(withList);
  });
}

test("at 3440 px one card keeps its size, and loading or no match moves nothing", async ({
  page,
}) => {
  await openFolder(page, 3440);
  await showCards(page);
  const card = await box(page, ".dashboard-tile");
  const parts = await steadyParts(page);
  const actions = await box(page, ".page__actions");

  // One match: a card as large as in a full row.
  const search = page.getByRole("searchbox", { name: t("dashboards.search") });
  await search.fill(firstTitle);
  await expect(page.locator(".dashboard-tile")).toHaveCount(1);
  expect(await box(page, ".dashboard-tile")).toEqual(card);

  // No match: the notice keeps the toolbar's width, the actions their place.
  await search.fill(unique("nothing"));
  await expect(page.getByText(t("dashboards.empty.search"))).toBeVisible();
  expect((await box(page, ".browser__main > .empty-state")).width).toBe(parts.toolbar.width);
  expect(await steadyParts(page)).toEqual(parts);
  expect(await box(page, ".page__actions")).toEqual(actions);

  // Loading: the page is as wide before the cards come as with them.
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(/\/dashboards\?.*layout=true/, async (route) => {
    await held;
    await route.continue();
  });
  await page.goto(`/dashboards?folder=${folderId}`);
  await expect(page.locator(".browser__main > .loading")).toBeVisible();
  await expect.poll(() => box(page, ".page__actions")).toEqual(actions);
  release();
  await expect(page.locator(".dashboard-tile")).toHaveCount(DASHBOARDS);
  expect(await box(page, ".page__actions")).toEqual(actions);
  expect(await steadyParts(page)).toEqual(parts);
});

test("at 3440 px Load more stands in the middle of the cards and is as wide as the list", async ({
  page,
}) => {
  // The first page says that another one follows.
  await page.route(/\/api\/orgs\/[^/]+\/dashboards\?/, async (route) => {
    const answer = await route.fetch();
    await route.fulfill({
      response: answer,
      json: { ...((await answer.json()) as object), nextCursor: "next" },
    });
  });
  await openFolder(page, 3440);
  const more = ".browser__main > .button";
  await expect(page.locator(more)).toHaveText(t("dashboards.loadMore"));
  expect((await box(page, more)).width).toBe((await box(page, ".dashboard-table-frame")).width);

  await showCards(page);
  const button = await box(page, more);
  const grid = await box(page, ".dashboard-tiles");
  expect(Math.abs(button.left + button.right - (grid.left + grid.right))).toBeLessThanOrEqual(2);
  expect(button.width).toBeLessThanOrEqual((await box(page, ".dashboard-tile")).width);
});
