import { OWNER, unique } from "../support/api";
import { t } from "../support/i18n";
import { expect, signInByRequest, test } from "../support/test";
import { emptyDashboard, path, person, told } from "./shell-kit";

test.use({ sentinels: false });
test.beforeEach(({ consoleGuard }) => consoleGuard.allow(/.*/));

test("SHELL-11 Back under the search on a changed settings page closes the search", async ({
  page,
}) => {
  await signInByRequest(page, OWNER.email, OWNER.password);
  await page.goto("/dashboards");
  await page.goto("/admin/server/mail");
  const setUp = page.getByRole("button", { name: t("settings.mail.setUp") });
  await setUp.click();
  await page.getByLabel(t("settings.mail.host")).fill("mail.example.com");
  await page.keyboard.press("ControlOrMeta+K");
  const palette = page.getByRole("combobox", { name: t("shell.palette.label") });
  await expect(palette).toBeVisible();
  await page.goBack();
  await page.waitForTimeout(1_000);
  await page.screenshot({ path: test.info().outputPath("back.png") });
  expect(
    {
      search: await palette.isVisible(),
      question: await page.getByRole("dialog", { name: t("dashboards.leave.title") }).isVisible(),
    },
    "Back closes the layer on top first, as on every other page",
  ).toEqual({ search: false, question: false });
});

test("SHELL-12 Enter right after typing runs what was typed", async ({ page }) => {
  const me = await person("admin");
  const recent = await emptyDashboard(unique("Zuletzt"));
  await signInByRequest(page, me.email, me.password);
  await page.goto(`/dashboards/${recent}`);
  await expect(page.locator("main h1")).toBeVisible();
  await page.waitForTimeout(1_000);
  await page.goto("/reports");
  await expect(page.getByRole("heading", { level: 1, name: "Reports" })).toBeVisible();
  // Control: with a pause before Enter the page opens.
  await page.keyboard.press("ControlOrMeta+K");
  await page.keyboard.type("Alerting");
  await page.waitForTimeout(1_000);
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/alerting/);
  await page.goto("/reports");
  await expect(page.getByRole("heading", { level: 1, name: "Reports" })).toBeVisible();
  await page.keyboard.press("ControlOrMeta+K");
  await expect(page.getByRole("option").first()).toBeVisible();
  await page.keyboard.type("Alerting", { delay: 15 });
  await page.keyboard.press("Enter");
  await page.waitForTimeout(3_000);
  await page.screenshot({ path: test.info().outputPath("landed.png") });
  expect(path(page) + new URL(page.url()).search, "typed Alerting and pressed Enter").toMatch(
    /^\/alerting/,
  );
});

test("SHELL-13 typing on a closed long select searches for the whole word", async ({ page }) => {
  const me = await person("editor");
  await signInByRequest(page, me.email, me.password);
  await page.goto("/account");
  const zone = page.getByLabel(t("shell.preferences.timeZone")).first();
  await zone.focus();
  await page.keyboard.type("Lisbon", { delay: 80 });
  await page.waitForTimeout(400);
  const search = page.getByRole("combobox", { name: t("common.select.search") });
  const field = page.locator(".select-popup__search");
  const typed = (await field.count()) > 0 ? await field.first().inputValue() : "(no field)";
  await page.screenshot({ path: test.info().outputPath("typed.png") });
  void search;
  expect(typed, "the search field holds what was typed").toBe("Lisbon");
});

test("SHELL-14 the last theme chosen stays when the first answer comes late", async ({ page }) => {
  const me = await person("editor");
  await signInByRequest(page, me.email, me.password);
  await page.goto("/dashboards");
  await expect(page.getByRole("heading", { level: 1, name: "Dashboards" })).toBeVisible();
  let n = 0;
  await page.route("**/api/me/preferences", async (route) => {
    if (route.request().method() !== "PATCH") return route.fallback();
    n += 1;
    const late = n === 1;
    const answer = await route.fetch();
    if (late) await new Promise((resolve) => setTimeout(resolve, 3_000));
    await route.fulfill({ response: answer });
  });
  const choose = async (theme: "dark" | "light") => {
    await page.getByRole("button", { name: t("userMenu.label") }).click();
    await page.getByRole("menuitemradio", { name: t(`theme.${theme}`), exact: true }).click();
  };
  const shown = () => page.evaluate(() => document.documentElement.outerHTML.slice(0, 300));
  await choose("dark");
  await page.waitForTimeout(500);
  await choose("light");
  await page.waitForTimeout(1_000);
  const right = await shown();
  await page.waitForTimeout(4_000);
  const after = await shown();
  await page.screenshot({ path: test.info().outputPath("theme.png") });
  expect(n, "both choices were sent").toBe(2);
  expect(after, "the page keeps the last choice after the late answer").toBe(right);
});

test("SHELL-15 undo works from another page, and twice does nothing worse", async ({ page }) => {
  const me = await person("editor");
  await signInByRequest(page, me.email, me.password);
  await page.goto("/account/profile");
  await page.goto("/account");
  const week = page.getByLabel(t("shell.preferences.weekStartsOn"));
  await week.click();
  await page.getByRole("option", { name: t("shell.preferences.week.sunday") }).click();
  const undo = page.getByRole("button", { name: t("common.undo") });
  await expect(undo).toBeVisible();
  await page.locator('nav a[href$="/dashboards"]:visible').first().click();
  await expect(page).toHaveURL(/\/dashboards/);
  await undo.dblclick();
  await page.waitForTimeout(2_000);
  const stored = (await (await page.request.get("/api/me/preferences")).json()) as {
    weekStart: string | null;
  };
  expect({ weekStart: stored.weekStart, told: await told(page) }).toMatchObject({
    weekStart: null,
  });
});
