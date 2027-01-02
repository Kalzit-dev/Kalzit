import { join } from "node:path";
import type { Page } from "@playwright/test";
import { Api, type Member, regionDashboard, unique } from "./support/api";
import { seriousViolations } from "./support/axe";
import { t } from "./support/i18n";
import { enableSwitches } from "./support/switches";
import { expect, signInByRequest, test } from "./support/test";

/**
 * The Start page made of blocks (board Start089, behind `start_blocks`): the grid over the whole
 * width at every window size and one column on a phone, for an editor with a view of their own, a
 * viewer who follows Kalzit's default, and a member without rights.
 */

const SIZES = [
  { width: 360, height: 780 },
  { width: 800, height: 900 },
  { width: 1280, height: 800 },
  { width: 3440, height: 1300 },
] as const;

const PLACES = {
  quickActions: { x: 0, y: 0, w: 24, h: 3 },
  favorites: { x: 0, y: 3, w: 14, h: 7 },
  recents: { x: 14, y: 3, w: 10, h: 7 },
};

let owner: Api;
let editor: Member;
let viewer: Member;
let guest: Member;
/** What this file made on the shared server, to delete in this order. */
const made: string[] = [];

async function member(name: string, role: string): Promise<Member> {
  const one = await owner.createMember(unique(name), role);
  made.unshift(`/api/orgs/${owner.orgId}/members/${one.id}`);
  return one;
}

/** Three dashboards marked and opened by this person. */
async function withDashboards(person: Api, dashboards: readonly string[]): Promise<void> {
  for (const id of dashboards) {
    const path = `/api/orgs/${owner.orgId}/dashboards/${id}`;
    expect((await person.context.put(`${path}/star`)).ok()).toBe(true);
    expect((await person.context.post(`${path}/views`)).ok()).toBe(true);
  }
}

test.beforeAll(async ({ world }) => {
  owner = await Api.owner();
  const org = `/api/orgs/${owner.orgId}`;
  const dashboards: string[] = [];
  for (const title of [
    "Tagesgeschäft",
    "Lieferkette",
    "Lagerbestand der Außenlager Nord und Ost",
  ]) {
    const id = await owner.createDashboard(regionDashboard(unique(title), world.sourceId));
    made.push(`${org}/dashboards/${id}`);
    dashboards.push(id);
  }
  const role = await owner.context.post(`${org}/roles`, {
    data: { name: unique("Gast"), description: "", permissions: ["teams:read"] },
  });
  expect(role.ok(), await role.text()).toBe(true);
  const roleId = ((await role.json()) as { id: string }).id;
  made.push(`${org}/roles/${roleId}`);
  editor = await member("Lea Editor", "editor");
  viewer = await member("Jonas Viewer", "viewer");
  guest = await member("Tomas Gast", roleId);
  for (const one of [editor, viewer]) {
    const person = await Api.signIn(one.email, one.password);
    await withDashboards(person, dashboards);
    if (one === editor) {
      const view = await person.context.post(`${org}/start/views`, {
        data: {
          name: "Mein Start",
          from: "empty",
          doc: {
            schema: 1,
            blocks: Object.entries(PLACES).map(([type, grid]) => ({ id: type, type, grid })),
            narrowOrder: ["favorites"],
          },
        },
      });
      expect(view.ok(), await view.text()).toBe(true);
    }
    await person.dispose();
  }
});

test.afterAll(async () => {
  for (const path of made.splice(0)) {
    const gone = await owner.context.delete(path);
    expect(gone.ok(), `${path}: ${await gone.text()}`).toBe(true);
  }
  await owner.dispose();
});

test.beforeEach(async ({ page }) => {
  await enableSwitches(page, "start_blocks");
});

const block = (page: Page, key: string) =>
  page.getByRole("region", { name: t(`start.block.${key}`), exact: true });

async function open(page: Page, person: Member, greeting = "start.hello"): Promise<void> {
  await signInByRequest(page, person.email, person.password);
  await page.goto("/");
  await expect(
    page.getByRole("heading", { level: 1, name: t(greeting, { name: person.name }) }),
  ).toBeVisible();
}

/** A picture of the whole page beside the test's other files, to look at. */
const picture = (page: Page, name: string) =>
  page.screenshot({
    path: join(test.info().config.rootDir, ".output", "start", `${name}.png`),
    fullPage: true,
  });

for (const size of SIZES) {
  test(`an editor's own view at ${size.width} px`, async ({ page }) => {
    await page.setViewportSize(size);
    await open(page, editor);
    const rows = block(page, "favorites").getByRole("listitem");
    await expect(rows.first()).toBeVisible();
    await expect(block(page, "recents").getByRole("listitem").first()).toBeVisible();
    await expect(
      block(page, "quickActions").getByRole("link", { name: t("start.action.dashboard.name") }),
    ).toBeVisible();

    const grid = await page.locator(".block-grid").boundingBox();
    const main = await page.locator("#main").boundingBox();
    expect(grid).not.toBeNull();
    expect(main).not.toBeNull();
    const boxes = await page
      .locator(".block-grid__cell")
      .evaluateAll((cells) => cells.map((cell) => cell.getBoundingClientRect().toJSON()));
    const [first, second, third] = boxes as DOMRect[];
    if (first === undefined || second === undefined || third === undefined || grid === null) {
      throw new Error("three blocks expected");
    }
    if (size.width < 768) {
      // One column, the view's own order first, then the reading order.
      for (const box of [first, second, third]) {
        expect(box.x).toBeCloseTo(grid.x, 0);
        expect(box.width).toBeCloseTo(grid.width, 0);
      }
      expect(await page.getByRole("heading", { level: 2 }).allTextContents()).toEqual([
        t("start.block.favorites"),
        t("start.block.quickActions"),
        t("start.block.recents"),
      ]);
    } else {
      // Edge to edge: no cap and no empty side, whatever the window.
      expect(first.width).toBeCloseTo(grid.width, 0);
      expect(second.x).toBeCloseTo(grid.x, 0);
      expect(second.y).toBeCloseTo(third.y, 0);
      expect(third.x + third.width).toBeCloseTo(grid.x + grid.width, 0);
      const inset = grid.x - (main?.x ?? 0);
      expect((main?.x ?? 0) + (main?.width ?? 0) - (grid.x + grid.width)).toBeLessThan(inset + 24);
    }
    // No block scrolls in itself, and nothing in it is cut at its lower edge.
    for (const key of ["favorites", "recents", "quickActions"]) {
      const body = block(page, key).locator(".start-block__body");
      expect(
        await body.evaluate((node) => node.scrollHeight - node.clientHeight),
        key,
      ).toBeLessThanOrEqual(1);
    }
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      ),
    ).toBe(0);
    expect(await seriousViolations(page)).toEqual([]);
    await picture(page, `editor-${size.width}`);
  });

  test(`Kalzit's default for a viewer at ${size.width} px`, async ({ page }) => {
    await page.setViewportSize(size);
    await open(page, viewer);
    await expect(block(page, "favorites").getByRole("listitem").first()).toBeVisible();
    await expect(block(page, "recents").getByRole("listitem").first()).toBeVisible();
    await expect(block(page, "quickActions")).toHaveCount(0);
    await picture(page, `viewer-${size.width}`);
  });

  test(`a member without rights at ${size.width} px`, async ({ page }) => {
    await page.setViewportSize(size);
    await open(page, guest, "start.welcome");
    await expect(page.getByRole("heading", { name: t("start.nothingShared.title") })).toBeVisible();
    await expect(page.locator(".block-grid")).toHaveCount(0);
    await picture(page, `guest-${size.width}`);
  });
}

test("the links of the blocks lead to the dashboards", { tag: "@smoke" }, async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await open(page, editor);
  const title = block(page, "favorites").getByRole("link").first();
  const name = await title.textContent();
  await title.click();
  await expect(page.getByRole("heading", { level: 1, name: name ?? "" })).toBeVisible();
  await page.goBack();
  await block(page, "favorites")
    .getByRole("link", { name: t("shell.start.allDashboards") })
    .click();
  await expect(page).toHaveURL(/\/dashboards$/);
});

test("quick actions without room are in the menu", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await open(page, editor);
  const actions = block(page, "quickActions");
  await actions.getByRole("button", { name: t("start.action.more") }).click();
  await page.getByRole("menuitem", { name: t("start.action.report.name") }).click();
  await expect(page).toHaveURL(/\/reports\/new/);
});
