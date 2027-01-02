import type { Page } from "@playwright/test";
import { Api, unique } from "./support/api";
import { t } from "./support/i18n";
import { expect, signInOwner, test } from "./support/test";

/**
 * The dashboards page uses the whole width of the main area, as a list and as cards (board
 * FullWidth, owner decision of 31 Dec 2026): a wide monitor shows more columns or more cards per
 * row, all cards of one width, and nothing at all moves when the display changes.
 */

const DASHBOARDS = 10;
/** The narrowest a card may get: `--size-tile-min`. */
const CARD_MIN = 280;
/** Between two cards: `--space-3`. */
const CARD_GAP = 12;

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

/** What stays in place when the display changes. */
async function steadyParts(page: Page) {
  // The heading's box fills the row up to the actions; its words stand at its start.
  const { left, top } = await box(page, ".page__header h1");
  return {
    title: { left, top },
    side: await box(page, ".dashboards-side"),
    toolbar: await box(page, ".dashboards-toolbar"),
    display: await box(page, ".dashboards-display"),
    actions: await box(page, ".page__actions"),
  };
}

/** How far the main area could scroll sideways. */
const sideways = (page: Page) =>
  page.locator(".shell__main").evaluate((main) => main.scrollWidth - main.clientWidth);

for (const width of [1280, 1920, 2560, 3440]) {
  test(`at ${width} px the list and the cards fill the main area, cards of one width`, async ({
    page,
  }) => {
    await openFolder(page, width);
    const content = await box(page, ".shell__content");
    const list = await box(page, ".dashboard-table-frame");
    expect(Math.abs(list.right - content.right)).toBeLessThanOrEqual(1);
    expect(await sideways(page)).toBeLessThanOrEqual(0);
    const withList = await steadyParts(page);

    await showCards(page);
    expect(await steadyParts(page), "nothing moves").toEqual(withList);
    expect(await sideways(page)).toBeLessThanOrEqual(0);

    const cards = await page.locator(".dashboard-tile").evaluateAll((all) =>
      all.map((card) => {
        const { top, width: cardWidth } = card.getBoundingClientRect();
        return { top: Math.round(top), width: Math.round(cardWidth) };
      }),
    );
    const grid = await box(page, ".dashboard-tiles");
    // As many as fit, the last row, which is not full, included.
    const inRow = Math.floor((grid.width + CARD_GAP) / (CARD_MIN + CARD_GAP));
    expect(cards.filter((card) => card.top === cards[0]?.top)).toHaveLength(
      Math.min(inRow, DASHBOARDS),
    );
    for (const card of cards) {
      expect(card.width).toBeGreaterThanOrEqual(CARD_MIN);
      expect(Math.abs(card.width - (cards[0]?.width ?? 0))).toBeLessThanOrEqual(1);
    }

    // The cards end with the main area's content, and the page's actions stand at that end.
    expect(Math.abs(grid.right - content.right)).toBeLessThanOrEqual(1);
    expect(Math.abs(withList.actions.right - grid.right)).toBeLessThanOrEqual(1);

    await display(page, "list").click();
    await expect(page.locator(".dashboard-row")).toHaveCount(DASHBOARDS);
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

for (const width of [1280, 3440]) {
  test(`at ${width} px an empty dashboard is a frame over the whole canvas`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 });
    await signInOwner(page);
    await page.goto(`/dashboards/${dashboardIds[0]}`);
    const edit = page.locator(".empty-state").getByRole("button", { name: t("dashboards.edit") });
    await expect(edit).toBeVisible();
    const canvas = await box(page, ".dash-canvas");
    const frame = await box(page, ".dash-canvas .empty-state__frame");
    expect(frame.left).toBe(canvas.left);
    expect(frame.width).toBe(canvas.width);
    // The words and the button under them start at one edge, inside the frame.
    const title = await box(page, ".empty-state__title");
    expect((await box(page, ".empty-state__actions")).left).toBe(title.left);
    expect(title.left - frame.left).toBeLessThan(40);
  });
}

test("at 3440 px Load more stands at the left edge, under the list and under the cards", async ({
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
  const underList = await box(page, more);
  expect(underList.left).toBe((await box(page, ".dashboard-table-frame")).left);

  await showCards(page);
  const button = await box(page, more);
  expect(button.left).toBe((await box(page, ".dashboard-tiles")).left);
  expect(button.width).toBe(underList.width);
  expect(button.width).toBeLessThanOrEqual((await box(page, ".dashboard-tile")).width);
});
