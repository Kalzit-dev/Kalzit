import { unique } from "../support/api";
import { t } from "../support/i18n";
import { selectOption } from "../support/select";
import { expect, signInByRequest, test } from "../support/test";
import { emptyDashboard, path, person, retitle, told } from "./shell-kit";

test.use({ sentinels: false });
test.beforeEach(({ consoleGuard }) => consoleGuard.allow(/.*/));

const isPatch = (url: string, method: string) =>
  url.includes("/api/me/preferences") && method === "PATCH";

test("SHELL-1 a setting changed without a connection says so", async ({ page, context }) => {
  const me = await person("editor");
  await signInByRequest(page, me.email, me.password);
  await page.goto("/account");
  const week = page.getByLabel(t("shell.preferences.weekStartsOn"));
  const zone = page.getByLabel(t("shell.preferences.timeZone"));
  await selectOption(week, { label: t("shell.preferences.week.sunday") });
  await expect(page.getByText(t("shell.preferences.saved.weekStart"))).toBeVisible();
  await expect(week).not.toHaveAttribute("aria-disabled", "true");

  await context.setOffline(true);
  await selectOption(week, { label: t("shell.preferences.week.saturday") });
  await page.waitForTimeout(12_000);
  const state = `alerts: "${await told(page)}", time zone select aria-disabled: ${await zone.getAttribute("aria-disabled")}`;
  await page.screenshot({ path: test.info().outputPath("offline-setting.png") });
  expect(state, "12 s after a change without a connection the page says that it failed").toMatch(
    /alerts: ".+"/,
  );
});

test("SHELL-1b a change made without a connection is not sent later from another page", async ({
  page,
  context,
}) => {
  const me = await person("editor");
  await signInByRequest(page, me.email, me.password);
  await page.goto("/dashboards");
  await page.goto("/account");
  const week = page.getByLabel(t("shell.preferences.weekStartsOn"));
  await expect(week).toBeVisible();
  const sent: string[] = [];
  page.on("request", (r) => {
    if (isPatch(r.url(), r.method())) sent.push(r.postData() ?? "");
  });
  await context.setOffline(true);
  await selectOption(week, { label: t("shell.preferences.week.saturday") });
  await page.waitForTimeout(8_000);
  const before = [...sent];
  const said = await told(page);
  await context.setOffline(false);
  await page.waitForTimeout(6_000);
  expect(
    { before, said, after: sent.slice(before.length) },
    "nothing is sent on its own after the connection is back unless the page said it waits",
  ).toMatchObject({ after: [] });
});

test("SHELL-2 a page opened without a connection says so", async ({ page, context }) => {
  const me = await person("editor");
  await signInByRequest(page, me.email, me.password);
  await page.goto("/dashboards");
  await expect(page.getByRole("heading", { level: 1, name: "Dashboards" })).toBeVisible();
  const nav = page.locator("nav, aside");
  // The code of the pages is there already, only the answers are missing.
  await nav.locator('a[href$="/data-sources"]:visible').first().click();
  await expect(page).toHaveURL(/data-sources/);
  await nav.locator('a[href$="/alerting"]:visible').first().click();
  await expect(page).toHaveURL(/alerting/);
  await nav.locator('a[href$="/dashboards"]:visible').first().click();
  await expect(page).toHaveURL(/dashboards/);
  await context.setOffline(true);
  await page.waitForTimeout(500);
  await nav.locator('a[href$="/reports"]:visible').first().click();
  await page.waitForTimeout(15_000);
  await page.screenshot({ path: test.info().outputPath("offline-page.png") });
  const main = (await page.locator("main").innerText()).replace(/\s+/g, " ").slice(0, 400);
  const at = path(page);
  expect(
    { at, told: await told(page), main },
    "15 s after the click on Reports the page tells that the server cannot be reached",
  ).toMatchObject({ told: expect.stringMatching(/.+/) as unknown as string });
});

test("SHELL-3 the search without a connection does not say nothing was found", async ({
  page,
  context,
}) => {
  const title = unique("Wasserwerk");
  await emptyDashboard(title);
  const me = await person("editor");
  await signInByRequest(page, me.email, me.password);
  await page.goto("/dashboards");
  await expect(page.getByRole("heading", { level: 1, name: "Dashboards" })).toBeVisible();
  const box = page.getByRole("combobox", { name: t("shell.palette.label") });
  await page.keyboard.press("ControlOrMeta+K");
  await box.fill(title);
  await expect(page.getByRole("option", { name: new RegExp(title) })).toBeVisible();
  await page.keyboard.press("Escape");
  await context.setOffline(true);
  await page.keyboard.press("ControlOrMeta+K");
  await box.fill(title.slice(0, -1));
  await page.waitForTimeout(10_000);
  await page.screenshot({ path: test.info().outputPath("offline-palette.png") });
  const text = await page.getByRole("dialog").last().innerText();
  expect(text, "an unreachable server is not 'nothing found'").not.toContain(
    t("shell.palette.noResults"),
  );
});

test("SHELL-4 one failed session check does not take a dashboard being edited off the screen", async ({
  page,
}) => {
  test.setTimeout(200_000);
  const id = await emptyDashboard(unique("Pruefung"));
  const me = await person("editor");
  await signInByRequest(page, me.email, me.password);
  await page.goto(`/dashboards/${id}`);
  const title = unique("Entwurf");
  await retitle(page, title);
  await page.waitForTimeout(63_000);
  await page.route("**/api/me", (route) =>
    route.fulfill({ status: 503, contentType: "application/json", body: "{}" }),
  );
  await page.keyboard.press("t");
  await page.keyboard.press("ArrowLeft");
  await page.waitForTimeout(12_000);
  await page.screenshot({ path: test.info().outputPath("me-failed.png") });
  const gone = await page.getByText(/could not load$/).isVisible();
  await page.unroute("**/api/me");
  if (gone) {
    await page.getByRole("button", { name: t("common.retry") }).click();
    await page.waitForTimeout(3_000);
  }
  const kept = await page.getByRole("heading", { level: 1, name: title }).isVisible();
  expect({ gone, kept }, "the page stays, with the change").toEqual({ gone: false, kept: true });
});


test("SHELL-1c a cancelled dialog does not make the folder once the connection is back", async ({
  page,
  context,
}) => {
  const me = await person("admin");
  await signInByRequest(page, me.email, me.password);
  await page.goto("/dashboards");
  await page.getByRole("button", { name: t("dashboards.folders.new") }).click();
  const dialog = page.getByRole("dialog", { name: t("dashboards.folders.newTitle") });
  const name = unique("Doch nicht");
  await dialog.getByLabel(t("dashboards.folders.name"), { exact: true }).fill(name);
  await context.setOffline(true);
  await dialog.getByRole("button", { name: t("dashboards.folders.save"), exact: true }).click();
  await page.waitForTimeout(8_000);
  await page.screenshot({ path: test.info().outputPath("saving.png") });
  const said = await told(page);
  const open = await dialog.isVisible();
  if (open) {
    await dialog.getByRole("button", { name: t("dashboards.dialog.cancel") }).click();
    await page.waitForTimeout(500);
    const discard = page.getByRole("alertdialog").or(page.getByRole("dialog")).last();
    if (await discard.isVisible()) {
      await page.screenshot({ path: test.info().outputPath("still-open.png") });
    }
  }
  await context.setOffline(false);
  await page.waitForTimeout(5_000);
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: "Dashboards" })).toBeVisible();
  await page.waitForTimeout(2_000);
  const made = await page.getByText(name).count();
  expect({ open, said, made }, "cancelled while offline: no folder appears").toMatchObject({
    made: 0,
  });
});
