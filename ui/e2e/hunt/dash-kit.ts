import type { Locator, Page } from "@playwright/test";
import { Api, unique } from "../support/api";
import { t } from "../support/i18n";
import { type ConsoleGuard, expect } from "../support/test";

/** What the dashboard hunts share: small dashboards, another person's save, what is stored. */

export interface Grid {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface StoredPanel {
  id: string;
  title: string;
  grid: Grid;
  [key: string]: unknown;
}

export interface StoredModel {
  title: string;
  panels: StoredPanel[];
  rows?: { id: string; title: string }[];
  variables: Record<string, unknown>[];
  [key: string]: unknown;
}

export interface Stored {
  id: string;
  version: number;
  folderId: string | null;
  model: StoredModel;
}

export function textPanel(id: string, title: string, grid: Grid): StoredPanel {
  return {
    id,
    type: "text",
    title,
    grid,
    targets: [],
    options: { mode: "markdown", content: `Text of ${id}` },
  };
}

/** Two text panels side by side: nothing to query, so a test measures only the page. */
export function plainModel(title: string, extra: Record<string, unknown> = {}) {
  return {
    schemaVersion: 1,
    title,
    timeRange: { from: "now-6h", to: "now" },
    variables: [],
    panels: [
      textPanel("p1", "First", { x: 0, y: 0, w: 8, h: 6 }),
      textPanel("p2", "Second", { x: 12, y: 0, w: 8, h: 6 }),
    ],
    ...extra,
  };
}

export async function withOwner<T>(run: (owner: Api) => Promise<T>): Promise<T> {
  const owner = await Api.owner();
  try {
    return await run(owner);
  } finally {
    await owner.dispose();
  }
}

export const create = (model: Record<string, unknown>) =>
  withOwner((owner) => owner.createDashboard(model));

export const plain = (name: string, extra: Record<string, unknown> = {}) =>
  create(plainModel(unique(name), extra));

export function stored(id: string): Promise<Stored> {
  return withOwner(async (owner) => {
    const answer = await owner.context.get(`/api/orgs/${owner.orgId}/dashboards/${id}`);
    expect(answer.status(), "the dashboard is readable").toBe(200);
    return (await answer.json()) as Stored;
  });
}

/** Another person saves the dashboard; answers the new version. */
export function saveElsewhere(
  id: string,
  change: (model: StoredModel) => StoredModel,
): Promise<number> {
  return withOwner(async (owner) => {
    const path = `/api/orgs/${owner.orgId}/dashboards/${id}`;
    const now = (await (await owner.context.get(path)).json()) as Stored;
    const answer = await owner.context.put(path, {
      data: { model: change(now.model), version: now.version, message: "saved elsewhere" },
    });
    expect(answer.ok(), await answer.text()).toBe(true);
    return now.version + 1;
  });
}

export const card = (page: Page, id: string): Locator =>
  page.locator(`article[data-panel-id="${id}"]`);

/** A panel's place as the page draws it. */
export async function placeOf(page: Page, id: string): Promise<Grid> {
  return card(page, id).evaluate((element) => {
    const style = getComputedStyle(element);
    const read = (name: string) => Number(style.getPropertyValue(name));
    return { x: read("--col") - 1, y: read("--row") - 1, w: read("--w"), h: read("--h") };
  });
}

/** Every panel on the page: id, title and place, ordered by id. */
export async function shownPanels(page: Page) {
  const shown = await page.locator("article[data-panel-id]").evaluateAll((elements) =>
    elements.map((element) => {
      const style = getComputedStyle(element);
      const read = (name: string) => Number(style.getPropertyValue(name));
      return {
        id: (element as HTMLElement).dataset.panelId ?? "",
        title: element.querySelector("h2")?.textContent?.trim() ?? "",
        grid: { x: read("--col") - 1, y: read("--row") - 1, w: read("--w"), h: read("--h") },
      };
    }),
  );
  return shown.sort((a, b) => a.id.localeCompare(b.id));
}

export function storedPanels(model: StoredModel) {
  return model.panels
    .map((p) => ({
      id: p.id,
      title: p.title,
      grid: { x: p.grid.x, y: p.grid.y, w: p.grid.w, h: p.grid.h },
    }))
    .sort((a, b) => a.id.localeCompare(b.id));
}

export const saveButton = (page: Page) =>
  page.getByRole("button", { name: t("dashboards.save"), exact: true });

export async function openEditing(page: Page, id: string, wait = "p1"): Promise<void> {
  await page.goto(`/dashboards/${id}?edit=true`);
  await expect(card(page, wait)).toBeVisible();
  await expect(saveButton(page)).toBeVisible();
}

/** Makes a panel one column wider with the arrange keys. */
export async function widen(page: Page, id: string): Promise<number> {
  const before = await placeOf(page, id);
  await card(page, id).locator(".panel-card__handle").focus();
  await page.keyboard.press("Shift+ArrowRight");
  await expect.poll(async () => (await placeOf(page, id)).w).toBe(before.w + 1);
  return before.w + 1;
}

export async function panelMenu(page: Page, id: string, action: RegExp): Promise<void> {
  await card(page, id)
    .getByRole("button", { name: /^Panel menu of/ })
    .click();
  await page.getByRole("menuitem", { name: action }).click();
}

export const saveDialog = (page: Page) =>
  page.getByRole("dialog", { name: t("dashboards.save.title"), exact: true });

export const submitOf = (dialog: Locator) =>
  dialog.getByRole("button", { name: t("dashboards.save.submit"), exact: true });

export async function save(page: Page): Promise<void> {
  await saveButton(page).click();
  const dialog = saveDialog(page);
  await submitOf(dialog).click();
  await expect(dialog).toHaveCount(0);
}

/** Console output of a connection that is gone or an answer the test makes fail. */
export function expectFailures(guard: ConsoleGuard): void {
  guard.allow(/Failed to load resource/);
  guard.allow(/ERR_INTERNET_DISCONNECTED|ERR_NETWORK_CHANGED|ERR_FAILED/);
  guard.allow(/WebSocket|EventSource/);
}

export const isDashboard = (id: string) => (url: URL) =>
  url.pathname.endsWith(`/dashboards/${id}`) && url.pathname.startsWith("/api/");

export const later = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
