import { join } from "node:path";
import type { Page } from "@playwright/test";
import { Api, fixturesDir, unique } from "./support/api";
import { pattern, t } from "./support/i18n";
import { expect, signInOwner, test } from "./support/test";

/**
 * The data source form in a real browser: nothing typed is lost, and no result stands beside
 * settings it is not about.
 */

const salesDb = () => join(fixturesDir(), "sales.db");
const name = (page: Page) => page.getByLabel(t("datasources.form.name"), { exact: true });
const field = (page: Page, key: string) =>
  page.getByRole("textbox", { name: new RegExp(`^${t(`datasources.settings.${key}`)}( \\(|$)`) });
const saveButton = (page: Page) =>
  page.getByRole("button", { name: t("datasources.form.save"), exact: true });
const testButton = (page: Page) =>
  page.getByRole("button", { name: t("datasources.health.test"), exact: true }).first();
const health = (page: Page) => page.locator(".ds-health-region");
const heading = (page: Page, text: string) =>
  page.getByRole("heading", { level: 1, name: text, exact: true });
const leaveDialog = (page: Page) => page.getByRole("dialog", { name: t("dashboards.leave.title") });
const exploreLink = (page: Page) =>
  page
    .getByRole("navigation", { name: t("nav.label") })
    .getByRole("link", { name: t("explore.nav"), exact: true });

async function openByPalette(page: Page, title: string) {
  await page.keyboard.press("ControlOrMeta+K");
  const palette = page.getByRole("dialog", { name: t("shell.palette.title") });
  await palette.getByRole("combobox").fill(title);
  await palette
    .getByRole("option", { name: new RegExp(title) })
    .first()
    .click();
  await expect(palette).toBeHidden();
}

test("a source opened from the search has its own form, test and save", async ({ page }) => {
  const owner = await Api.owner();
  const [one, two] = [unique("Form first"), unique("Form second")];
  const settings = (host: string) => ({ host, port: 1, database: "db", user: "reader" });
  const a = await owner.createSqliteSource(one, salesDb());
  const b = await owner.createSource(two, "postgres", settings("127.0.0.12"));
  await signInOwner(page);
  // B was open a moment ago, so its data is at hand.
  await page.goto(`/data-sources/${b}`);
  await expect(name(page)).toHaveValue(two);
  await openByPalette(page, one);
  await expect(page).toHaveURL(new RegExp(a));
  await testButton(page).click();
  await expect(health(page)).toContainText(pattern("datasources.health.ok"));
  await openByPalette(page, two);
  await expect(heading(page, two)).toBeVisible();
  await expect(name(page)).toHaveValue(two);
  await expect(health(page)).not.toContainText(pattern("datasources.health.ok"));
  await name(page).fill(`${two} renamed`);
  await saveButton(page).click();
  await expect(heading(page, `${two} renamed`)).toBeVisible();
  const answer = await owner.context.get(`/api/orgs/${owner.orgId}/datasources/${b}`);
  expect(await answer.json()).toMatchObject({
    name: `${two} renamed`,
    settings: { host: "127.0.0.12" },
  });
  await owner.dispose();
});

test("a refused save and a filled new form both ask before the page is left", async ({
  page,
  consoleGuard,
}) => {
  // The name is taken: the browser logs the 409.
  consoleGuard.allow(/status of 409 .*\/datasources\/[0-9a-f-]+$/);
  const owner = await Api.owner();
  const [taken, mine] = [unique("Form taken"), unique("Form mine")];
  await owner.createSqliteSource(taken, salesDb());
  const id = await owner.createSqliteSource(mine, salesDb());
  await owner.dispose();
  await signInOwner(page);
  await page.goto(`/data-sources/${id}`);
  await name(page).fill(taken);
  await saveButton(page).click();
  await expect(page.getByText(/^Another data source already has this name/)).toBeVisible();
  await exploreLink(page).click();
  await expect(leaveDialog(page)).toBeVisible();
  await leaveDialog(page)
    .getByRole("button", { name: t("dashboards.leave.confirm"), exact: true })
    .click();
  await expect(page).toHaveURL(/\/explore/);

  await page.goto("/data-sources/new?kind=postgres");
  await field(page, "host").fill("db.example.test");
  await exploreLink(page).click();
  await expect(leaveDialog(page)).toBeVisible();
  await leaveDialog(page)
    .getByRole("button", { name: t("dashboards.dialog.cancel") })
    .click();
  await expect(field(page, "host")).toHaveValue("db.example.test");
  // Another kind drops what was typed as well.
  await page.getByRole("link", { name: t("datasources.new.changeKind") }).click();
  await expect(leaveDialog(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(field(page, "host")).toHaveValue("db.example.test");
  await page.getByRole("link", { name: t("datasources.new.changeKind") }).click();
  await leaveDialog(page)
    .getByRole("button", { name: t("dashboards.leave.confirm"), exact: true })
    .click();
  await expect(field(page, "host")).toBeHidden();
  await expect(page).toHaveURL(/\/data-sources\/new$/);
});

test("what is typed stays over a slow save and a closed conflict question", async ({
  page,
  consoleGuard,
}) => {
  consoleGuard.allow(/status of 409 .*\/datasources\/[0-9a-f-]+$/);
  const owner = await Api.owner();
  const mine = unique("Form slow");
  const id = await owner.createSqliteSource(mine, salesDb());
  await signInOwner(page);
  await page.goto(`/data-sources/${id}`);
  let release = () => {};
  const held = new Promise<void>((done) => {
    release = done;
  });
  await page.route(new RegExp(`/datasources/${id}$`), async (route) => {
    if (route.request().method() === "PATCH") await held;
    await route.continue();
  });
  await name(page).fill(`${mine} one`);
  await saveButton(page).click();
  await name(page).fill(`${mine} one two`);
  release();
  await expect(heading(page, `${mine} one`)).toBeVisible();
  await expect(name(page)).toHaveValue(`${mine} one two`);

  const other = await owner.context.patch(`/api/orgs/${owner.orgId}/datasources/${id}`, {
    data: { name: `${mine} colleague`, secrets: {} },
  });
  expect(other.ok(), await other.text()).toBe(true);
  await owner.dispose();
  await saveButton(page).click();
  const conflict = page.getByRole("dialog", { name: t("datasources.conflict.title") });
  await expect(conflict).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(conflict).toBeHidden();
  await expect(name(page)).toHaveValue(`${mine} one two`);
});

test("a connection string with a password is typed by hand", async ({ page }) => {
  await signInOwner(page);
  await page.goto("/data-sources/new?kind=postgres");
  await page
    .getByRole("radio", { name: t("datasources.connString.string") })
    .check({ force: true });
  const box = page.getByRole("textbox", { name: t("datasources.connString.label"), exact: true });
  await box.fill("");
  await box.pressSequentially("postgres://reader:secret@db.example.test:5433/warehouse");
  await box.blur();
  await expect(box).toHaveValue("postgres://reader:••••••••@db.example.test:5433/warehouse");
  await page
    .getByRole("radio", { name: t("datasources.connString.fields") })
    .check({ force: true });
  await expect(field(page, "host")).toHaveValue("db.example.test");
  await expect(field(page, "port")).toHaveValue("5433");
  await expect(field(page, "database")).toHaveValue("warehouse");
});
