import { OWNER, unique } from "../support/api";
import { t } from "../support/i18n";
import { expect, signInOwner, test } from "../support/test";
import {
  card,
  create,
  expectFailures,
  isDashboard,
  later,
  openEditing,
  panelMenu,
  placeOf,
  plain,
  plainModel,
  save,
  saveButton,
  saveDialog,
  saveElsewhere,
  stored,
  submitOf,
  widen,
} from "./dash-kit";

test.use({ viewport: { width: 1600, height: 1000 } });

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
  await page.getByRole("button", { name: t("dashboards.edit"), exact: true }).first().click();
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
  await expect(
    dialog.getByRole("button", { name: t("dashboards.save.saving") }),
    "the dialog waits",
  ).toBeVisible();
  await dialog.getByRole("button", { name: t("dashboards.dialog.cancel"), exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect((await stored(id)).version, "nothing saved yet").toBe(1);
  await context.setOffline(false);
  await later(5_000);
  expect((await stored(id)).version, "the cancelled save stored nothing").toBe(1);
});

test("DASH-2b edits made after cancelling a slow save are not lost when it answers", async ({
  page,
}) => {
  const id = await plain("Abgebrochen langsam");
  await signInOwner(page);
  await openEditing(page, id);
  await widen(page, "p1");
  await page.route(isDashboard(id), async (route) => {
    if (route.request().method() === "PUT") await later(4_000);
    await route.fallback();
  });
  await saveButton(page).click();
  const dialog = saveDialog(page);
  const answered = page.waitForResponse(
    (r) => isDashboard(id)(new URL(r.url())) && r.request().method() === "PUT",
  );
  await submitOf(dialog).click();
  await dialog.getByRole("button", { name: t("dashboards.dialog.cancel"), exact: true }).click();
  await expect(dialog).toHaveCount(0);
  const width = await widen(page, "p2");
  await answered;
  await later(2_500);
  expect((await placeOf(page, "p2")).w, "the edit made after Cancel is still there").toBe(width);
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

test("DASH-14 unsaved changes come back after the session ended and the same person signs in", async ({
  page,
  consoleGuard,
}) => {
  expectFailures(consoleGuard);
  const id = await plain("Sitzung zu Ende");
  await signInOwner(page);
  await openEditing(page, id);
  const width = await widen(page, "p1");
  const out = await page.evaluate(async () => {
    const answer = await fetch("/api/auth/logout", { method: "POST" });
    return answer.status;
  });
  expect(out, "the session is over").toBeLessThan(300);
  await saveButton(page).click();
  await submitOf(saveDialog(page)).click();
  const email = page.getByLabel(t("access.login.email"));
  const leave = page.getByRole("button", { name: t("dashboards.leave.confirm"), exact: true });
  await expect(email.or(leave).first()).toBeVisible();
  if (await leave.isVisible()) {
    test.info().annotations.push({ type: "note", description: "asked before going to sign in" });
    await leave.click();
  }
  await expect(email).toBeVisible();
  await expect(page.getByText(t("access.login.expiredDetail"))).toBeVisible();
  await email.fill(OWNER.email);
  await page.getByLabel(t("access.login.password"), { exact: true }).fill(OWNER.password);
  await page.getByRole("button", { name: t("access.login.submit") }).click();
  await expect(page).toHaveURL(new RegExp(`/dashboards/${id}`));
  await expect(card(page, "p1")).toBeVisible();
  await later(1_500);
  expect((await placeOf(page, "p1")).w, "“you continue where you left off”").toBe(width);
});

test("DASH-20 a double click on Save stores one version", async ({ page }) => {
  const id = await plain("Doppelklick");
  await signInOwner(page);
  await openEditing(page, id);
  await widen(page, "p1");
  await saveButton(page).click();
  await submitOf(saveDialog(page)).dblclick();
  await expect(saveDialog(page)).toHaveCount(0);
  await later(1_500);
  expect((await stored(id)).version, "one save, one version").toBe(2);
  await expect(page.getByText(t("dashboards.conflict.title"))).toHaveCount(0);
});

test("DASH-21 a double click on Create makes one dashboard", async ({ page }) => {
  const title = unique("Doppelt angelegt");
  await signInOwner(page);
  await page.goto("/dashboards?create=dashboard");
  const dialog = page.getByRole("dialog", { name: t("dashboards.new.title") });
  await dialog.getByLabel(t("dashboards.new.titleLabel")).fill(title);
  await dialog.getByRole("button", { name: t("dashboards.new.create"), exact: true }).dblclick();
  await expect(page).toHaveURL(/\/dashboards\/[0-9a-f-]{36}/);
  await later(1_000);
  await page.goto(`/dashboards?q=${encodeURIComponent(title)}`);
  await expect(page.getByRole("link", { name: title }).first()).toBeVisible();
  await expect(page.getByRole("link", { name: title }), "one dashboard").toHaveCount(1);
});

test("DASH-22 back asks, forward and a reload keep the unsaved change", async ({ page }) => {
  const id = await plain("Zurück und vor");
  page.on("dialog", (dialog) => void dialog.accept());
  await signInOwner(page);
  await page.goto("/dashboards");
  await page.goto(`/dashboards/${id}`);
  await page.getByRole("button", { name: t("dashboards.edit"), exact: true }).first().click();
  const width = await widen(page, "p1");
  await page.getByRole("button", { name: t("dashboards.settings"), exact: true }).click();
  await expect(page).toHaveURL(/\/settings/);
  await page.goBack();
  await expect(card(page, "p1")).toBeVisible();
  expect((await placeOf(page, "p1")).w, "back from the settings").toBe(width);
  await page.goForward();
  await expect(page).toHaveURL(/\/settings/);
  await page.goBack();
  await page.reload();
  await expect(card(page, "p1")).toBeVisible();
  await expect.poll(async () => (await placeOf(page, "p1")).w, "after a reload").toBe(width);
  await expect(saveButton(page)).toBeEnabled();
});

test("DASH-23 two tabs change the same dashboard: the second save asks", async ({
  page,
  context,
  consoleGuard,
}) => {
  consoleGuard.allow(/status of 409/);
  const id = await plain("Zwei Tabs");
  await signInOwner(page);
  const second = await context.newPage();
  await openEditing(page, id);
  await openEditing(second, id);
  await widen(page, "p1");
  const width = await widen(second, "p2");
  await save(page);
  await expect.poll(async () => (await stored(id)).version).toBe(2);
  await saveButton(second).click();
  await submitOf(saveDialog(second)).click();
  const conflict = second.getByRole("dialog", { name: t("dashboards.conflict.title") });
  await expect(conflict).toBeVisible();
  await conflict.getByRole("button", { name: t("dashboards.conflict.overwrite") }).click();
  await expect(conflict).toHaveCount(0);
  await expect.poll(async () => (await stored(id)).version).toBe(3);
  const model = (await stored(id)).model;
  expect(model.panels.find((p) => p.id === "p2")?.grid.w).toBe(width);
});

test("DASH-24 a save while offline goes through once the connection is back", async ({
  page,
  context,
  consoleGuard,
}) => {
  expectFailures(consoleGuard);
  const id = await plain("Speichern ohne Verbindung");
  await signInOwner(page);
  await openEditing(page, id);
  const width = await widen(page, "p1");
  await saveButton(page).click();
  await context.setOffline(true);
  await submitOf(saveDialog(page)).click();
  await later(1_500);
  await context.setOffline(false);
  await expect.poll(async () => (await stored(id)).version, { timeout: 15_000 }).toBe(2);
  await expect(saveDialog(page)).toHaveCount(0);
  await later(1_500);
  expect((await placeOf(page, "p1")).w).toBe(width);
  await expect(saveButton(page), "nothing is left to save").toBeDisabled();
});
