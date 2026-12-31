import type { Page } from "@playwright/test";
import { unique } from "../support/api";
import { t } from "../support/i18n";
import { expect, signInByRequest, test } from "../support/test";
import { emptyDashboard, person } from "./shell-kit";

test.use({ sentinels: false });
test.beforeEach(({ consoleGuard }) => consoleGuard.allow(/.*/));

async function start(page: Page, preferences: Record<string, unknown> = {}, role = "admin") {
  const me = await person(role);
  await signInByRequest(page, me.email, me.password);
  const saved = await page.request.patch("/api/me/preferences", { data: preferences });
  expect(saved.ok(), await saved.text()).toBe(true);
  return me;
}

test("SHELL-40 a session that ended while reading leads back to the same address", async ({
  page,
  context,
}) => {
  const id = await emptyDashboard(unique("Lesen"));
  const me = await start(page);
  await page.goto(`/dashboards/${id}?from=now-2d&to=now`);
  await expect(page.locator("main h1")).toBeVisible();
  await context.clearCookies();
  await page.keyboard.press("t");
  await page.keyboard.press("ArrowLeft");
  await expect(page.getByLabel(t("access.login.email"))).toBeVisible();
  await page.getByLabel(t("access.login.email")).fill(me.email);
  await page.getByLabel(t("access.login.password"), { exact: true }).fill(me.password);
  await page.getByRole("button", { name: t("access.login.submit") }).click();
  await expect(page).toHaveURL(new RegExp(`/dashboards/${id}\\?.*from=`));
});

test("SHELL-41 a dialog keeps its text while the theme of the system changes", async ({ page }) => {
  await start(page);
  await page.goto("/dashboards");
  await page.getByRole("button", { name: t("dashboards.folders.new") }).click();
  const dialog = page.getByRole("dialog", { name: t("dashboards.folders.newTitle") });
  const field = dialog.getByLabel(t("dashboards.folders.name"), { exact: true });
  await field.fill("Behalten");
  const color = () => dialog.evaluate((e) => getComputedStyle(e).backgroundColor);
  await page.emulateMedia({ colorScheme: "light" });
  const light = await color();
  await page.emulateMedia({ colorScheme: "dark" });
  await expect.poll(color).not.toBe(light);
  await expect(field).toHaveValue("Behalten");
  await expect(field).toBeFocused();
});

test("SHELL-42 a late answer to an earlier search does not replace the newer one", async ({
  page,
}) => {
  const key = unique("Suche").replace(" ", "");
  await emptyDashboard(`${key} Alpha`);
  await emptyDashboard(`${key} Alpha Beta`);
  await start(page);
  await page.route(
    (url) => (url.searchParams.get("q") ?? "").endsWith("Alpha"),
    async (route) => {
      const answer = await route.fetch();
      await new Promise((resolve) => setTimeout(resolve, 2_500));
      await route.fulfill({ response: answer }).catch(() => undefined);
    },
  );
  await page.goto("/dashboards");
  const search = page.locator("main").getByRole("searchbox").first();
  await search.fill(`${key} Alpha`);
  await page.waitForTimeout(500);
  await search.fill(`${key} Alpha Beta`);
  await page.waitForTimeout(4_500);
  await expect(page.locator("main table tbody tr")).toHaveCount(1);
  await expect(page.locator("main table tbody")).toContainText("Alpha Beta");
});

test("SHELL-43 the day the clock changes is a whole day in the picker", async ({ page }) => {
  const id = await emptyDashboard(unique("Uhr"));
  await start(page, { timeZone: "Europe/Berlin", language: "de" });
  await page.goto(`/dashboards/${id}`);
  const open = page.locator('button[aria-label^="Zeitraum: "]').first();
  await open.click();
  const from = page.getByLabel(t("dashboards.time.from", {}, "de"), { exact: true });
  const to = page.getByLabel(t("dashboards.time.to", {}, "de"), { exact: true });
  await from.fill("2026-10-25 00:00:00");
  await to.fill("2026-10-25 23:59:59");
  const line = page.locator(".time-dialog__resolved");
  await expect(line).toContainText("25.10.2026");
  const text = await line.innerText();
  await page.getByRole("button", { name: t("dashboards.time.apply", {}, "de") }).click();
  await expect(page).toHaveURL(/from=2026-10-24T22%3A00%3A00.000Z&to=2026-10-25T22%3A59%3A59/);
  expect(text).toMatch(/00:00:00.*23:59:59/);
});

test("SHELL-44 the search over the phone's menu closes first, then the menu", async ({ page }) => {
  await start(page);
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto("/dashboards");
  const drawer = page.locator('[role="dialog"]').first();
  await page.locator("header button, .top-bar button").first().click();
  await expect(drawer).toBeVisible();
  await page.locator("button.org-switcher").click();
  await expect(page.getByRole("menu")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(0);
  await expect(drawer).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(drawer).toBeHidden();
});
