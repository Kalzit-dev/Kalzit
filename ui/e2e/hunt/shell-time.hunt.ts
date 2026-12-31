import type { Page } from "@playwright/test";
import { OWNER, unique } from "../support/api";
import { t } from "../support/i18n";
import { expect, signInByRequest, test } from "../support/test";
import { emptyDashboard, person } from "./shell-kit";

test.use({ sentinels: false, timezoneId: "Europe/Berlin" });
test.beforeEach(({ consoleGuard }) => consoleGuard.allow(/.*/));

async function open(page: Page) {
  const id = await emptyDashboard(unique("Zeit"));
  const me = await person("editor");
  await signInByRequest(page, me.email, me.password);
  const zone = await page.request.patch("/api/me/preferences", {
    data: { timeZone: "Europe/Berlin" },
  });
  expect(zone.ok(), await zone.text()).toBe(true);
  await page.goto(`/dashboards/${id}`);
  await picker(page);
}

async function picker(page: Page) {
  await page
    .getByRole("button", { name: /^Time range: / })
    .first()
    .click();
  await expect(from(page)).toBeVisible();
}
const from = (page: Page) => page.getByLabel(t("dashboards.time.from"), { exact: true });
const to = (page: Page) => page.getByLabel(t("dashboards.time.to"), { exact: true });
const apply = (page: Page) => page.getByRole("button", { name: t("dashboards.time.apply") });

test("SHELL-16 the picker shows the times that were entered when it opens again", async ({
  page,
}) => {
  await open(page);
  await from(page).fill("2026-12-10 08:00");
  await to(page).fill("2026-12-10 18:00");
  await apply(page).click();
  await expect(page).toHaveURL(/from=2026-12-10T07/);
  await picker(page);
  await page.screenshot({ path: test.info().outputPath("again.png") });
  const text = `${await from(page).inputValue()} to ${await to(page).inputValue()}`;
  expect(text, "entered 08:00 to 18:00, Berlin time").toMatch(/08:00.* to .*18:00/);
});

test("SHELL-17 a time that does not exist (10:00:99) is refused", async ({ page }) => {
  await open(page);
  await from(page).fill("2026-12-10 10:99");
  await to(page).fill("2026-12-10 18:00");
  await apply(page).click();
  // Control: minutes are checked.
  await expect(page.getByText(t("dashboards.time.error.invalidFrom"))).toBeVisible();
  await from(page).fill("2026-12-10 10:00:99");
  await apply(page).click();
  await page.waitForTimeout(1_000);
  await page.screenshot({ path: test.info().outputPath("seconds.png") });
  await expect(
    page.getByText(t("dashboards.time.error.invalidFrom")),
    `second 99 is no time; the address now says ${new URL(page.url()).search}`,
  ).toBeVisible();
});

test("SHELL-18 picking a day with the keyboard keeps the focus in the picker", async ({ page }) => {
  await open(page);
  const button = page.getByRole("button", { name: t("toolbar.calendar.pickStart") });
  await button.focus();
  await page.keyboard.press("Enter");
  const grid = page.getByRole("grid").or(page.locator("table")).first();
  await expect(grid).toBeVisible();
  await grid.locator('button[tabindex="0"]').focus();
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("Enter");
  await page.waitForTimeout(500);
  const where = () =>
    page.evaluate(() => {
      const a = document.activeElement;
      return a === null || a === document.body
        ? "the page itself"
        : `${a.tagName} ${a.getAttribute("aria-label") ?? a.textContent?.slice(0, 40)}`;
    });
  const first = await where();
  const second = page.locator("table").first().locator('button[tabindex="0"]');
  let last = "(no second calendar)";
  if (await second.isVisible()) {
    await second.focus();
    await page.keyboard.press("Enter");
    await page.waitForTimeout(500);
    last = await where();
  }
  expect({ first, last }, "the focus after the start day and after the end day").not.toMatchObject({
    first: "the page itself",
  });
  expect(last).not.toBe("the page itself");
});

test("SHELL-19 the open calendar shows the month of the typed day", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: t("toolbar.calendar.pickStart") }).click();
  const caption = page.locator("table").first();
  await expect(caption).toBeVisible();
  await from(page).fill("2026-03-15 00:00");
  await page.waitForTimeout(500);
  await page.screenshot({ path: test.info().outputPath("month.png") });
  const dialog = await page.getByRole("dialog").last().innerText();
  expect(dialog, "typed a day in March while the calendar is open").toContain("March 2026");
});

test("SHELL-20 odd ranges: reversed, future, very long", async ({ page }) => {
  await open(page);
  await from(page).fill("2026-12-10 18:00");
  await to(page).fill("2026-12-10 08:00");
  await apply(page).click();
  await expect(page.getByText(t("dashboards.time.error.fromAfterTo"))).toBeVisible();
  await from(page).fill("2030-01-01 00:00");
  await to(page).fill("2030-01-02 00:00");
  await apply(page).click();
  await expect(page).toHaveURL(/from=2029-12-31T23/);
  await picker(page);
  await from(page).fill("now-9999y");
  await to(page).fill("now");
  await page.waitForTimeout(500);
  const shown = await page.locator(".time-dialog__resolved").innerText();
  await apply(page).click();
  await page.waitForTimeout(1_500);
  await page.screenshot({ path: test.info().outputPath("long.png") });
  const bad = await page.getByText(/could not load$/).isVisible();
  expect({ bad, shown, url: new URL(page.url()).search }).toMatchObject({ bad: false });
});

test("SHELL-23 the calendar of a date field shows the month of the typed day", async ({ page }) => {
  await signInByRequest(page, OWNER.email, OWNER.password);
  await page.goto("/admin/org/audit");
  const field = page.getByLabel(t("admin.audit.from"), { exact: true });
  await expect(field).toBeVisible();
  await page.getByRole("button", { name: t("serverAdmin.audit.pickFrom") }).click();
  await expect(page.locator(".admin-date-field__calendar")).toBeVisible();
  // Typing keeps the calendar open: the field is part of it.
  await field.fill("2026-03-15");
  await page.waitForTimeout(500);
  await page.screenshot({ path: test.info().outputPath("field.png") });
  await expect(page.locator(".admin-date-field__calendar")).toContainText("March 2026", {
    timeout: 2_000,
  });
});
