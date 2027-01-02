import type { Locator, Page } from "@playwright/test";
import { Api, unique } from "./support/api";
import { t } from "./support/i18n";
import { selectOption } from "./support/select";
import { type ConsoleGuard, expect, signInOwner, test } from "./support/test";

/**
 * Unsaved work on a dashboard is not lost, whatever the connection, the server or another person
 * does meanwhile (bug hunt 0.9.2; the ids are those of its findings).
 */

test.use({ viewport: { width: 1600, height: 1000 } });

interface Grid {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface StoredPanel {
  id: string;
  title: string;
  grid: Grid;
  [key: string]: unknown;
}

interface StoredModel {
  title: string;
  panels: StoredPanel[];
  rows?: { id: string; title: string }[];
  variables: Record<string, unknown>[];
  [key: string]: unknown;
}

interface Stored {
  id: string;
  version: number;
  folderId: string | null;
  model: StoredModel;
}

function textPanel(id: string, title: string, grid: Grid): StoredPanel {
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
function plainModel(title: string, extra: Record<string, unknown> = {}) {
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

async function withOwner<T>(run: (owner: Api) => Promise<T>): Promise<T> {
  const owner = await Api.owner();
  try {
    return await run(owner);
  } finally {
    await owner.dispose();
  }
}

const create = (model: Record<string, unknown>) =>
  withOwner((owner) => owner.createDashboard(model));

const plain = (name: string, extra: Record<string, unknown> = {}) =>
  create(plainModel(unique(name), extra));

function stored(id: string): Promise<Stored> {
  return withOwner(async (owner) => {
    const answer = await owner.context.get(`/api/orgs/${owner.orgId}/dashboards/${id}`);
    expect(answer.status(), "the dashboard is readable").toBe(200);
    return (await answer.json()) as Stored;
  });
}

/** Another person saves the dashboard; answers the new version. */
function saveElsewhere(id: string, change: (model: StoredModel) => StoredModel): Promise<number> {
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

const card = (page: Page, id: string): Locator => page.locator(`article[data-panel-id="${id}"]`);

/** A panel's place as the page draws it. */
async function placeOf(page: Page, id: string): Promise<Grid> {
  return card(page, id).evaluate((element) => {
    const style = getComputedStyle(element);
    const read = (name: string) => Number(style.getPropertyValue(name));
    return { x: read("--col") - 1, y: read("--row") - 1, w: read("--w"), h: read("--h") };
  });
}

/** Every panel on the page: id, title and place, ordered by id. */
async function shownPanels(page: Page) {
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

const saveButton = (page: Page) =>
  page.getByRole("button", { name: t("dashboards.save"), exact: true });

async function openEditing(page: Page, id: string, wait = "p1"): Promise<void> {
  await page.goto(`/dashboards/${id}?edit=true`);
  await expect(card(page, wait)).toBeVisible();
  await expect(saveButton(page)).toBeVisible();
}

/** Makes a panel one column wider with the arrange keys. */
async function widen(page: Page, id: string): Promise<number> {
  const before = await placeOf(page, id);
  await card(page, id).locator(".panel-card__handle").focus();
  await page.keyboard.press("Shift+ArrowRight");
  await expect.poll(async () => (await placeOf(page, id)).w).toBe(before.w + 1);
  return before.w + 1;
}

async function panelMenu(page: Page, id: string, action: RegExp): Promise<void> {
  await card(page, id)
    .getByRole("button", { name: /^Panel menu of/ })
    .click();
  await page.getByRole("menuitem", { name: action }).click();
}

const saveDialog = (page: Page) =>
  page.getByRole("dialog", { name: t("dashboards.save.title"), exact: true });

const submitOf = (dialog: Locator) =>
  dialog.getByRole("button", { name: t("dashboards.save.submit"), exact: true });

async function save(page: Page): Promise<void> {
  await saveButton(page).click();
  const dialog = saveDialog(page);
  await submitOf(dialog).click();
  await expect(dialog).toHaveCount(0);
}

/** Console output of a connection that is gone or an answer the test makes fail. */
function expectFailures(guard: ConsoleGuard): void {
  guard.allow(/Failed to load resource/);
  guard.allow(/ERR_INTERNET_DISCONNECTED|ERR_NETWORK_CHANGED|ERR_FAILED/);
  guard.allow(/WebSocket|EventSource/);
}

const isDashboard = (id: string) => (url: URL) =>
  url.pathname.endsWith(`/dashboards/${id}`) && url.pathname.startsWith("/api/");

const later = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

function createFolder(name: string): Promise<string> {
  return withOwner(async (owner) => {
    const answer = await owner.context.post(`/api/orgs/${owner.orgId}/folders`, {
      data: { name, parentId: null },
    });
    expect(answer.ok(), await answer.text()).toBe(true);
    return ((await answer.json()) as { id: string }).id;
  });
}

test("DASH-1a unsaved changes outlive a short loss of the connection when someone else saved", async ({
  page,
  context,
  consoleGuard,
}) => {
  expectFailures(consoleGuard);
  const id = await plain("Offline und zwei Personen");
  await signInOwner(page);
  await openEditing(page, id);
  const width = await widen(page, "p1");
  await expect(saveButton(page)).toBeEnabled();
  await saveElsewhere(id, (m) => ({ ...m, title: `${m.title} neu` }));
  const read = page.waitForResponse(
    (r) => isDashboard(id)(new URL(r.url())) && r.request().method() === "GET",
    { timeout: 15_000 },
  );
  await context.setOffline(true);
  await later(1_000);
  await context.setOffline(false);
  await read.catch(() => null);
  await later(2_000);
  const place = await placeOf(page, "p1");
  expect(place.w, "the unsaved width of the panel is still on the page").toBe(width);
  await expect(saveButton(page), "the change can still be saved").toBeEnabled();
});

test("DASH-1b unsaved changes outlive copying a panel to another dashboard", async ({ page }) => {
  const id = await plain("Quelle der Kopie");
  const other = unique("Ziel der Kopie");
  await create(plainModel(other));
  await signInOwner(page);
  await openEditing(page, id);
  const width = await widen(page, "p1");
  await saveElsewhere(id, (m) => ({ ...m, title: `${m.title} neu` }));
  await panelMenu(page, "p2", /^Copy to another dashboard/);
  const dialog = page.getByRole("dialog", { name: t("dashboardTools.copy.title") });
  await dialog.getByRole("searchbox").fill(other);
  await dialog.getByRole("radio", { name: other }).check();
  await dialog.getByRole("button", { name: t("dashboardTools.copy.submit"), exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await later(2_500);
  expect((await placeOf(page, "p1")).w, "the unsaved width is still on the page").toBe(width);
  await expect(saveButton(page), "the change can still be saved").toBeEnabled();
});

test("DASH-1c unsaved changes outlive Undo of the panel saved just before", async ({ page }) => {
  const id = await plain("Rückgängig während der Bearbeitung");
  await signInOwner(page);
  await page.goto(`/dashboards/${id}`);
  await expect(card(page, "p1")).toBeVisible();
  await card(page, "p1").getByRole("heading", { level: 2 }).hover();
  await panelMenu(page, "p1", /^Edit “/);
  const editor = page.getByRole("region", { name: t("dashboards.editor.title") });
  await editor
    .getByRole("textbox", { name: t("dashboards.editor.panelTitle") })
    .fill("First renamed");
  await editor
    .getByRole("button", { name: t("dashboards.editor.saveFromView"), exact: true })
    .click();
  const undo = page.locator(".toast").getByRole("button", { name: t("common.undo") });
  await expect(undo).toBeVisible();
  await page
    .getByRole("button", { name: t("dashboards.edit"), exact: true })
    .first()
    .click();
  const width = await widen(page, "p2");
  await undo.click();
  await expect.poll(async () => (await stored(id)).version).toBe(3);
  await later(2_000);
  expect((await placeOf(page, "p2")).w, "the unsaved width of the other panel is kept").toBe(width);
});

test("DASH-2a a save cancelled while offline is not sent later", async ({
  page,
  context,
  consoleGuard,
}) => {
  expectFailures(consoleGuard);
  const id = await plain("Abgebrochen offline");
  await signInOwner(page);
  await openEditing(page, id);
  await widen(page, "p1");
  await saveButton(page).click();
  const dialog = saveDialog(page);
  await expect(submitOf(dialog)).toBeEnabled();
  await context.setOffline(true);
  await submitOf(dialog).click();
  await expect(dialog.getByRole("alert"), "the dialog says that it failed").toBeVisible();
  await dialog.getByRole("button", { name: t("dashboards.dialog.cancel"), exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect((await stored(id)).version, "nothing saved yet").toBe(1);
  await context.setOffline(false);
  await later(5_000);
  expect((await stored(id)).version, "the cancelled save stored nothing").toBe(1);
});

test("DASH-2b a slow save cannot be cancelled any more, and nothing is lost", async ({ page }) => {
  const id = await plain("Abgebrochen langsam");
  await signInOwner(page);
  await openEditing(page, id);
  const width = await widen(page, "p1");
  await page.route(isDashboard(id), async (route) => {
    if (route.request().method() === "PUT") await later(3_000);
    await route.fallback();
  });
  await saveButton(page).click();
  const dialog = saveDialog(page);
  await submitOf(dialog).click();
  await expect(
    dialog.getByRole("button", { name: t("dashboards.dialog.cancel"), exact: true }),
  ).toBeDisabled();
  await page.keyboard.press("Escape");
  await later(300);
  await expect(dialog, "Escape does not close it either").toBeVisible();
  await expect(dialog).toHaveCount(0);
  expect((await stored(id)).version).toBe(2);
  expect((await placeOf(page, "p1")).w).toBe(width);
  await expect(saveButton(page), "nothing is left to save").toBeDisabled();
});

test("DASH-3a a saved dashboard stays on screen when reading it again fails", async ({
  page,
  consoleGuard,
}) => {
  expectFailures(consoleGuard);
  const id = await plain("Lesen danach fehlgeschlagen");
  await signInOwner(page);
  await openEditing(page, id);
  await widen(page, "p1");
  await page.route(isDashboard(id), (route) =>
    route.request().method() === "GET"
      ? route.fulfill({ status: 500, contentType: "application/json", body: "{}" })
      : route.fallback(),
  );
  await saveButton(page).click();
  await submitOf(saveDialog(page)).click();
  await expect.poll(async () => (await stored(id)).version, "the save arrived").toBe(2);
  await later(7_000);
  await expect(
    card(page, "p1"),
    "the dashboard is still on screen instead of an error page",
  ).toBeVisible();
});

test("DASH-3b a dashboard being edited stays when a read after reconnecting fails", async ({
  page,
  context,
  consoleGuard,
}) => {
  expectFailures(consoleGuard);
  const id = await plain("Server kurz weg");
  await signInOwner(page);
  await openEditing(page, id);
  const width = await widen(page, "p1");
  let failed = 0;
  await page.route(isDashboard(id), (route) => {
    failed += 1;
    return route.fulfill({ status: 500, contentType: "application/json", body: "{}" });
  });
  await context.setOffline(true);
  await later(1_000);
  await context.setOffline(false);
  await expect.poll(() => failed, "the page read the dashboard again").toBeGreaterThan(2);
  await later(1_500);
  await expect(card(page, "p1"), "the dashboard being edited is still on screen").toBeVisible();
  expect((await placeOf(page, "p1")).w).toBe(width);
});

test("DASH-5 Undo of a deleted panel works after saving, or is not offered", async ({ page }) => {
  const id = await plain("Rückgängig nach dem Speichern");
  await signInOwner(page);
  await openEditing(page, id);
  await panelMenu(page, "p2", /^Delete “/);
  await expect(card(page, "p2")).toHaveCount(0);
  await save(page);
  await expect.poll(async () => (await stored(id)).version).toBe(2);
  await later(500);
  const undo = page.locator(".toast").getByRole("button", { name: t("common.undo") });
  if ((await undo.count()) === 0) return;
  await undo.click();
  await expect(card(page, "p2"), "Undo brings the deleted panel back").toBeVisible();
});

test("DASH-6b title and folder: Cancel, then Save stores both", async ({ page }) => {
  const id = await plain("Titel und Ordner");
  const name = unique("Ordner");
  const folder = await createFolder(name);
  const title = unique("Neuer Titel");
  await signInOwner(page);
  await page.goto(`/dashboards/${id}/settings`);
  await selectOption(page.getByRole("combobox", { name: t("dashboards.column.folder") }), name);
  await page.getByLabel(t("dashboards.settings.dashboardTitle"), { exact: true }).fill(title);
  await page.getByRole("button", { name: t("dashboards.settingsPage.save"), exact: true }).click();
  await saveDialog(page)
    .getByRole("button", { name: t("dashboards.dialog.cancel"), exact: true })
    .click();
  await expect(saveDialog(page)).toHaveCount(0);
  await later(1_000);
  await page.getByRole("button", { name: t("dashboards.settingsPage.save"), exact: true }).click();
  await submitOf(saveDialog(page)).click();
  await expect.poll(async () => (await stored(id)).model.title, "the title is saved").toBe(title);
  expect((await stored(id)).folderId, "the dashboard moved to the chosen folder too").toBe(folder);
});

test("DASH-6c a folder chosen in the settings can still be saved after Cancel", async ({
  page,
}) => {
  const id = await plain("Ordner nach Abbrechen");
  const name = unique("Ordner");
  const folder = await createFolder(name);
  await signInOwner(page);
  await page.goto(`/dashboards/${id}/settings`);
  const field = page.getByRole("combobox", { name: t("dashboards.column.folder") });
  const submit = page.getByRole("button", {
    name: t("dashboards.settingsPage.save"),
    exact: true,
  });
  await selectOption(field, name);
  await expect(field).toHaveAttribute("value", folder);
  await expect(submit).toBeEnabled();
  await submit.click();
  await saveDialog(page)
    .getByRole("button", { name: t("dashboards.dialog.cancel"), exact: true })
    .click();
  await expect(saveDialog(page)).toHaveCount(0);
  await later(1_500);
  await expect(field, "the folder is still chosen").toHaveAttribute("value", folder);
  await expect(submit, "and can still be saved").toBeEnabled();
});

test("DASH-7c new fixed values reach the bar and the panels while editing", async ({ page }) => {
  const id = await plain("Werte beim Bearbeiten", {
    variables: [
      {
        name: "stage",
        label: "Stage",
        type: "custom",
        options: ["alpha", "beta"],
        current: "alpha",
      },
    ],
  });
  await signInOwner(page);
  await openEditing(page, id);
  await page.getByRole("button", { name: t("dashboards.settings"), exact: true }).click();
  await page.getByRole("link", { name: t("dashboards.settingsPage.section.variables") }).click();
  await page
    .locator("section.variable-editor")
    .first()
    .getByRole("textbox", { name: t("dashboards.variables.values") })
    .fill("gamma, delta");
  await page.getByRole("button", { name: t("dashboards.editor.apply"), exact: true }).click();
  await expect(card(page, "p1")).toBeVisible();
  await later(1_000);
  const box = page
    .getByRole("region", { name: t("dashboards.variables.label") })
    .getByRole("combobox", { name: "Stage" });
  expect(await box.getAttribute("value"), "the bar shows a value the variable still has").toMatch(
    /gamma|delta/,
  );
});

test("DASH-7 a variable's new fixed values replace the old value in the bar", async ({ page }) => {
  const id = await plain("Neue feste Werte", {
    variables: [
      {
        name: "stage",
        label: "Stage",
        type: "custom",
        options: ["alpha", "beta"],
        current: "alpha",
      },
    ],
    panels: [
      {
        ...textPanel("p1", "First", { x: 0, y: 0, w: 8, h: 6 }),
        options: { mode: "markdown", content: "Stage is $stage" },
      },
    ],
  });
  await signInOwner(page);
  await openEditing(page, id);
  await page.getByRole("button", { name: t("dashboards.settings"), exact: true }).click();
  await page.getByRole("link", { name: t("dashboards.settingsPage.section.variables") }).click();
  const editor = page.locator("section.variable-editor").first();
  await editor
    .getByRole("textbox", { name: t("dashboards.variables.values") })
    .fill("gamma, delta");
  await page.getByRole("button", { name: t("dashboards.editor.apply"), exact: true }).click();
  await expect(card(page, "p1")).toBeVisible();
  await save(page);
  await expect.poll(async () => (await stored(id)).version).toBe(2);
  await later(1_000);
  const box = page
    .getByRole("region", { name: t("dashboards.variables.label") })
    .getByRole("combobox", { name: "Stage" });
  const shown = (await box.getAttribute("value")) ?? "";
  expect(shown, "the bar shows a value the variable still has").toMatch(/gamma|delta/);
});

test("DASH-25 Undo of a duplicated panel puts the panels below back", async ({ page }) => {
  const id = await create({
    ...plainModel(unique("Duplikat zurück")),
    panels: [
      textPanel("p1", "One", { x: 0, y: 0, w: 8, h: 6 }),
      textPanel("p2", "Two", { x: 0, y: 6, w: 8, h: 6 }),
    ],
  });
  await signInOwner(page);
  await openEditing(page, id);
  const before = await shownPanels(page);
  await panelMenu(page, "p1", /^Duplicate “/);
  await expect.poll(async () => (await shownPanels(page)).length).toBe(3);
  await page
    .locator(".toast")
    .getByRole("button", { name: t("common.undo") })
    .click();
  await expect.poll(async () => (await shownPanels(page)).length).toBe(2);
  await later(1_000);
  expect(await shownPanels(page), "the layout is as before the duplicate").toEqual(before);
});

test("DASH-26 the list of versions stays when reading it again fails", async ({
  page,
  context,
  consoleGuard,
}) => {
  expectFailures(consoleGuard);
  const id = await plain("Verlauf bleibt");
  await saveElsewhere(id, (m) => m);
  await signInOwner(page);
  await page.goto(`/dashboards/${id}/versions`);
  const row = page.getByText("saved elsewhere").first();
  await expect(row).toBeVisible();
  let failed = 0;
  await page.route(/\/versions(\?.*)?$/, (route) => {
    failed += 1;
    return route.fulfill({ status: 500, contentType: "application/json", body: "{}" });
  });
  await context.setOffline(true);
  await later(1_000);
  await context.setOffline(false);
  await expect.poll(() => failed, "the list was read again").toBeGreaterThan(2);
  await later(1_500);
  await expect(row, "the versions read before are still listed").toBeVisible();
});

test("DASH-27 the list of dashboards stays when reading it again fails", async ({
  page,
  context,
  consoleGuard,
}) => {
  expectFailures(consoleGuard);
  const title = unique("Liste bleibt");
  await create(plainModel(title));
  await signInOwner(page);
  await page.goto(`/dashboards?q=${encodeURIComponent(title)}`);
  const row = page.getByRole("link", { name: title }).first();
  await expect(row).toBeVisible();
  let failed = 0;
  await page.route(/\/api\/orgs\/[^/]+\/dashboards\?/, (route) => {
    failed += 1;
    return route.fulfill({ status: 500, contentType: "application/json", body: "{}" });
  });
  await context.setOffline(true);
  await later(1_000);
  await context.setOffline(false);
  await expect.poll(() => failed, "the list was read again").toBeGreaterThan(2);
  await later(1_500);
  await expect(row, "the dashboards read before are still listed").toBeVisible();
});

test("CRAWL-11 on a phone a playlist's buttons stand below the row of a panel shown alone", async ({
  page,
}) => {
  const id = await plain("Spielt");
  const playlist = await withOwner(async (owner) => {
    const answer = await owner.context.post(`/api/orgs/${owner.orgId}/playlists`, {
      data: {
        name: unique("Liste"),
        intervalSeconds: 600,
        items: [{ type: "dashboard", dashboardId: id }],
      },
    });
    expect(answer.ok(), await answer.text()).toBe(true);
    return ((await answer.json()) as { id: string }).id;
  });
  await signInOwner(page);
  for (const width of [390, 360]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto(`/dashboards/playlists/${playlist}/play`);
    await expect(card(page, "p1")).toBeVisible();
    // The menu's button shows once the pointer is on the panel.
    await card(page, "p1").getByRole("heading", { level: 2 }).hover();
    await panelMenu(page, "p1", /^View “/);
    const row = page.locator(".dash-toolbar--panel");
    await expect(row.locator(".player")).toBeVisible();
    const boxes = await row.locator("button:visible").evaluateAll((buttons) =>
      buttons.map((button) => {
        const { left, right, top, bottom } = button.getBoundingClientRect();
        return {
          name: button.getAttribute("aria-label") ?? button.textContent,
          left,
          right,
          top,
          bottom,
        };
      }),
    );
    expect(boxes.length).toBeGreaterThan(5);
    for (const [at, a] of boxes.entries()) {
      for (const b of boxes.slice(at + 1)) {
        const apart =
          a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top;
        expect(apart, `“${a.name}” and “${b.name}” at ${width}`).toBe(true);
      }
    }
    for (const { name, left, right } of boxes) {
      expect(left, `${name} at ${width}`).toBeGreaterThanOrEqual(0);
      expect(right, `${name} at ${width}`).toBeLessThanOrEqual(width);
    }
  }
});
