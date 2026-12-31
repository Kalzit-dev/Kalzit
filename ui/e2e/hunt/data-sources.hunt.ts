import type { Page } from "@playwright/test";
import { Api, unique } from "../support/api";
import { pattern, t } from "../support/i18n";
import { expect, signInOwner, test } from "../support/test";
import { salesDb } from "./data-help";

test.use({ sentinels: false });
test.beforeEach(({ consoleGuard }) => consoleGuard.allow(/./));

const name = (page: Page) => page.getByLabel(t("datasources.form.name"), { exact: true });
const field = (page: Page, key: string) =>
  page.getByRole("textbox", { name: new RegExp(`^${t(`datasources.settings.${key}`)}( \\(|$)`) });
const saveButton = (page: Page) =>
  page.getByRole("button", { name: t("datasources.form.save"), exact: true });
const testButton = (page: Page) =>
  page.getByRole("button", { name: t("datasources.health.test"), exact: true }).first();
const health = (page: Page) => page.locator(".ds-health-region");
const h1 = (page: Page, text: string) =>
  page.getByRole("heading", { level: 1, name: text, exact: true });

/** A Postgres source nothing listens for, with a stored password. */
function postgres(owner: Api, label: string, host = "127.0.0.1") {
  return owner.createSource(
    label,
    "postgres",
    { host, port: 1, database: "db", user: "reader" },
    { password: "stored-secret" },
  );
}

async function openByPalette(page: Page, title: string) {
  await page.keyboard.press("ControlOrMeta+K");
  const palette = page.getByRole("dialog", { name: t("shell.palette.title") });
  await palette.getByRole("combobox").fill(title);
  await palette.getByRole("option", { name: new RegExp(title) }).first().click();
  await expect(palette).toBeHidden();
}

test("DATA-10a another data source opened from the command palette shows its own settings", async ({
  page,
}) => {
  const owner = await Api.owner();
  const [one, two] = [unique("Hunt first"), unique("Hunt second")];
  const a = await owner.createSqliteSource(one, salesDb());
  const b = await owner.createSqliteSource(two, salesDb());
  await owner.dispose();
  await signInOwner(page);
  // B was open a moment ago, so its data is at hand.
  await page.goto(`/data-sources/${b}`);
  await expect(name(page)).toHaveValue(two);
  await openByPalette(page, one);
  await expect(page).toHaveURL(new RegExp(a));
  await expect(h1(page, one)).toBeVisible();
  await openByPalette(page, two);
  await expect(page).toHaveURL(new RegExp(b));
  await expect(h1(page, two)).toBeVisible();
  await page.waitForTimeout(1000);
  expect(
    await name(page).inputValue(),
    `the page is headed "${two}" but its form holds the other source`,
  ).toBe(two);
});

test("DATA-10b saving after changing the source by the palette does not overwrite the other one", async ({
  page,
}) => {
  const owner = await Api.owner();
  const [one, two] = [unique("Hunt keep"), unique("Hunt target")];
  const settings = (host: string) => ({ host, port: 1, database: "db", user: "reader" });
  const a = await owner.createSource(one, "postgres", settings("127.0.0.11"));
  const b = await owner.createSource(two, "postgres", settings("127.0.0.12"));
  await signInOwner(page);
  await page.goto(`/data-sources/${b}`);
  await expect(name(page)).toHaveValue(two);
  await openByPalette(page, one);
  await expect(page).toHaveURL(new RegExp(a));
  await expect(h1(page, one)).toBeVisible();
  await openByPalette(page, two);
  await expect(h1(page, two)).toBeVisible();
  // A person gives the source on the page a better name; nothing else is touched.
  await name(page).fill(`${two} renamed`);
  await saveButton(page).click();
  await page.waitForTimeout(2500);
  const stored = (await (
    await owner.context.get(`/api/orgs/${owner.orgId}/datasources/${b}`)
  ).json()) as { name: string; settings: { host: string } };
  const conflict = await page
    .getByRole("dialog", { name: t("datasources.conflict.title") })
    .isVisible();
  await owner.dispose();
  expect(
    { name: stored.name, host: stored.settings.host, conflict },
    "a rename moved the source to the other one's host, or claimed a conflict nobody caused",
  ).toEqual({ name: `${two} renamed`, host: "127.0.0.12", conflict: false });
});

test("DATA-10c a source opened from the palette does not show the test of the one before", async ({
  page,
}) => {
  const owner = await Api.owner();
  const [one, two] = [unique("Hunt works"), unique("Hunt broken")];
  const a = await owner.createSqliteSource(one, salesDb());
  await postgres(owner, two);
  await owner.dispose();
  await signInOwner(page);
  await page.goto(`/data-sources/${a}`);
  await testButton(page).click();
  await expect(health(page)).toContainText(pattern("datasources.health.ok"));
  await openByPalette(page, two);
  await expect(h1(page, two)).toBeVisible();
  await page.waitForTimeout(1000);
  await expect(
    health(page),
    "a source that was never tested (and cannot connect) shows 'Connected'",
  ).not.toContainText(pattern("datasources.health.ok"));
});

test("DATA-11 a refused save keeps the question about unsaved changes", async ({ page }) => {
  const owner = await Api.owner();
  const [taken, mine] = [unique("Hunt taken"), unique("Hunt mine")];
  await owner.createSqliteSource(taken, salesDb());
  const id = await owner.createSqliteSource(mine, salesDb());
  await owner.dispose();
  await signInOwner(page);
  await page.goto(`/data-sources/${id}`);
  await name(page).fill(taken);
  const leave = page.getByRole("dialog", { name: t("dashboards.leave.title") });
  const away = page
    .getByRole("navigation", { name: t("nav.label") })
    .getByRole("link", { name: t("explore.nav"), exact: true });
  // Control: before the save the page asks.
  await away.click();
  await expect(leave).toBeVisible();
  await leave.getByRole("button", { name: t("dashboards.dialog.cancel") }).click();
  await expect(leave).toBeHidden();
  await saveButton(page).click();
  await expect(page.getByText(t("datasources.form.nameTaken"))).toBeVisible();
  await expect(name(page)).toHaveValue(taken);
  await away.click();
  await expect(leave, "after the refused save the page is left without a question").toBeVisible();
});

test("DATA-12 the test of one kind does not show under the next kind", async ({ page }) => {
  await signInOwner(page);
  await page.goto("/data-sources/new?kind=postgres");
  await name(page).fill(unique("Hunt pg"));
  await field(page, "host").fill("127.0.0.1");
  await field(page, "port").fill("1");
  await field(page, "database").fill("db");
  await field(page, "user").fill("reader");
  await testButton(page).click();
  await expect(health(page)).toContainText(t("datasources.health.failed"), { timeout: 30_000 });
  await page.getByRole("link", { name: t("datasources.new.changeKind") }).click();
  await page.getByRole("link", { name: "SQLite", exact: true }).click();
  await expect(field(page, "path")).toBeVisible();
  await page.waitForTimeout(500);
  await expect(
    health(page),
    "an empty SQLite form says its connection failed",
  ).not.toContainText(t("datasources.health.failed"));
});

test("DATA-13 a filled form for a new source is not left without a question", async ({ page }) => {
  await signInOwner(page);
  await page.goto("/data-sources/new?kind=postgres");
  await name(page).fill(unique("Hunt typed"));
  await field(page, "host").fill("db.example.test");
  await field(page, "database").fill("warehouse");
  await field(page, "user").fill("reader");
  await page
    .getByRole("navigation", { name: t("nav.label") })
    .getByRole("link", { name: t("explore.nav"), exact: true })
    .click();
  await page.waitForTimeout(1500);
  const asked = await page.getByRole("dialog").isVisible();
  if (!asked) await page.goBack();
  await page.waitForTimeout(1000);
  const kept = (await field(page, "host").inputValue()) === "db.example.test";
  expect(asked || kept, "everything typed is gone without a question").toBe(true);
});

test("DATA-14 what is typed while a save runs is kept", async ({ page }) => {
  const owner = await Api.owner();
  const mine = unique("Hunt slow save");
  const id = await owner.createSqliteSource(mine, salesDb());
  await owner.dispose();
  await signInOwner(page);
  await page.goto(`/data-sources/${id}`);
  await page.route(new RegExp(`/datasources/${id}$`), async (route) => {
    if (route.request().method() === "PATCH") await new Promise((done) => setTimeout(done, 2500));
    await route.continue();
  });
  await name(page).fill(`${mine} one`);
  await saveButton(page).click();
  const disabled = await name(page).isDisabled();
  if (disabled) return;
  await name(page).fill(`${mine} one two`);
  await expect(h1(page, `${mine} one`)).toBeVisible();
  await page.waitForTimeout(500);
  expect(await name(page).inputValue(), "the later typing was thrown away").toBe(
    `${mine} one two`,
  );
});

test("DATA-15 closing the conflict question keeps what was typed", async ({ page }) => {
  const owner = await Api.owner();
  const mine = unique("Hunt conflict");
  const id = await owner.createSqliteSource(mine, salesDb());
  await signInOwner(page);
  await page.goto(`/data-sources/${id}`);
  await expect(name(page)).toHaveValue(mine);
  const other = await owner.context.patch(`/api/orgs/${owner.orgId}/datasources/${id}`, {
    data: { name: `${mine} colleague`, secrets: {} },
  });
  expect(other.ok(), await other.text()).toBe(true);
  await owner.dispose();
  await name(page).fill(`${mine} typed by me`);
  await saveButton(page).click();
  const conflict = page.getByRole("dialog", { name: t("datasources.conflict.title") });
  await expect(conflict).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(conflict).toBeHidden();
  expect(await name(page).inputValue(), "Escape loaded the stored version over my text").toBe(
    `${mine} typed by me`,
  );
});

test("DATA-16 a connection string with a password can be typed by hand", async ({ page }) => {
  await signInOwner(page);
  await page.goto("/data-sources/new?kind=postgres");
  await page.getByRole("radio", { name: t("datasources.connString.string") }).check({ force: true });
  const box = page.getByRole("textbox", { name: t("datasources.connString.label"), exact: true });
  await box.fill("");
  await box.pressSequentially("postgres://reader:secret@db.example.test:5433/warehouse", {
    delay: 20,
  });
  const text = await box.inputValue();
  await page.getByRole("radio", { name: t("datasources.connString.fields") }).check({ force: true });
  await page.waitForTimeout(300);
  const got = {
    host: await field(page, "host").inputValue(),
    port: await field(page, "port").inputValue(),
    database: await field(page, "database").inputValue(),
  };
  expect(got, `the box held: ${text}`).toEqual({
    host: "db.example.test",
    port: "5433",
    database: "warehouse",
  });
});

test("DATA-17 a password typed before stays when the string is edited", async ({ page }) => {
  await signInOwner(page);
  await page.goto("/data-sources/new?kind=postgres");
  await field(page, "host").fill("db.example.test");
  await field(page, "database").fill("db");
  await field(page, "user").fill("reader");
  const password = page.locator('input[type="password"]').first();
  await password.fill("typed-before");
  await page.getByRole("radio", { name: t("datasources.connString.string") }).check({ force: true });
  const box = page.getByRole("textbox", { name: t("datasources.connString.label"), exact: true });
  await box.press("End");
  await box.pressSequentially("2");
  await page.getByRole("radio", { name: t("datasources.connString.fields") }).check({ force: true });
  await expect(field(page, "host")).toBeVisible();
  expect(await password.inputValue(), "the password typed before is gone without a word").toBe(
    "typed-before",
  );
});

test("DATA-18 a slow test of old settings does not show as the test of the new ones", async ({
  page,
}) => {
  const owner = await Api.owner();
  const mine = unique("Hunt stale test");
  const id = await postgres(owner, mine);
  await owner.dispose();
  await signInOwner(page);
  await page.goto(`/data-sources/${id}`);
  await page.route(/\/datasources\/test$/, async (route) => {
    await new Promise((done) => setTimeout(done, 2500));
    await route.fulfill({ json: { ok: true, latencyMs: 7, message: "" } });
  });
  await field(page, "database").fill("tested");
  await page.locator(".ds-secret button").first().click().catch(() => undefined);
  const password = page.locator('input[type="password"]').first();
  if ((await password.count()) > 0) await password.fill("again");
  const asked = page.waitForRequest(/\/datasources\/test$/);
  await testButton(page).click();
  await asked;
  await field(page, "database").fill("changed-since");
  await page.waitForTimeout(4000);
  await expect(
    health(page),
    "'Connected' stands below settings that were never tested",
  ).not.toContainText(pattern("datasources.health.ok"));
});

test("DATA-19 a double click on Restore shows no error", async ({ page }) => {
  const owner = await Api.owner();
  const mine = unique("Hunt restore");
  const id = await owner.createSqliteSource(mine, salesDb());
  await owner.context.delete(`/api/orgs/${owner.orgId}/datasources/${id}`);
  await signInOwner(page);
  await page.goto("/data-sources");
  await page.getByRole("link", { name: t("datasources.trash.link") }).click();
  const restore = page.getByRole("button", { name: t("datasources.restoreNamed", { name: mine }) });
  await restore.dblclick();
  await expect(restore).toHaveCount(0);
  await page.waitForTimeout(1500);
  const alerts = (await page.getByRole("alert").allInnerTexts()).filter((x) => x.trim() !== "");
  const live = await owner.context.get(`/api/orgs/${owner.orgId}/datasources/${id}`);
  await owner.dispose();
  expect(live.status(), "control: the source is back").toBe(200);
  expect(alerts, "an error is shown for a source that was restored").toEqual([]);
});

test("DATA-C4 control: a Postgres source is tested, kept with its secret, moved and deleted", async ({
  page,
}) => {
  const owner = await Api.owner();
  const mine = unique("Hunt whole");
  await signInOwner(page);
  await page.goto("/data-sources/new?kind=postgres");
  await name(page).fill(mine);
  await field(page, "host").fill("127.0.0.1");
  await field(page, "port").fill("1");
  await field(page, "database").fill("db");
  await field(page, "user").fill("reader");
  await page.locator('input[type="password"]').first().fill("a-secret");
  await testButton(page).click();
  await expect(health(page)).toContainText(t("datasources.health.failed"), { timeout: 30_000 });
  const create = page.getByRole("button", { name: t("datasources.form.create"), exact: true });
  await create.dblclick();
  await expect(h1(page, mine)).toBeVisible();
  const id = new URL(page.url()).pathname.split("/").pop() ?? "";
  const get = async () =>
    (await (await owner.context.get(`/api/orgs/${owner.orgId}/datasources/${id}`)).json()) as {
      name: string;
      settings: { host: string };
      secrets: { password?: { set: boolean } };
    };
  expect((await get()).secrets.password?.set).toBe(true);
  await name(page).fill(`${mine} renamed`);
  await saveButton(page).click();
  await expect(h1(page, `${mine} renamed`)).toBeVisible();
  expect((await get()).secrets.password?.set, "a rename keeps the password").toBe(true);
  await field(page, "host").fill("127.0.0.2");
  await saveButton(page).click();
  await expect(page.getByText(t("datasources.secret.reenter")).first()).toBeVisible();
  await page.locator('input[type="password"]').first().fill("new-secret");
  await saveButton(page).click();
  await expect(page.getByText(t("datasources.form.saved"), { exact: true })).toBeVisible();
  expect((await get()).settings.host).toBe("127.0.0.2");
  await page.getByRole("button", { name: t("datasources.edit.trash"), exact: true }).click();
  await page
    .getByRole("dialog", { name: t("datasources.delete.title") })
    .getByRole("button", { name: t("datasources.delete.confirm") })
    .click();
  await expect(page).toHaveURL(/\/data-sources$/);
  await page.getByRole("button", { name: t("common.undo"), exact: true }).click();
  await expect.poll(async () => (await get()).name).toBe(`${mine} renamed`);
  await owner.dispose();
});

test("DATA-20 clearing the search by the navigation shows all saved analyses", async ({ page }) => {
  await signInOwner(page);
  await page.goto("/explore/saved?q=nothing-is-called-this");
  const search = page.getByRole("searchbox", { name: t("analyses.list.search") });
  await expect(search).toHaveValue("nothing-is-called-this");
  await page
    .getByRole("navigation", { name: t("nav.label") })
    .getByRole("link", { name: t("analyses.nav"), exact: true })
    .click();
  await page.waitForTimeout(1500);
  expect(new URL(page.url()).search, "the old search came back into the address").toBe("");
});

test("DATA-21 an Undo of 'move to trash' that fails says so", async ({ page }) => {
  const owner = await Api.owner();
  const source = await owner.createSqliteSource(unique("Hunt undo"), salesDb());
  const title = unique("Hunt trashed");
  const { analysisModel } = await import("./data-help");
  await owner.createAnalysis(analysisModel(title, source, "SELECT 1 AS n"));
  await owner.dispose();
  await signInOwner(page);
  await page.goto(`/explore/saved?q=${encodeURIComponent(title)}`);
  await page.getByRole("button", { name: t("analyses.row.actions", { title }) }).click();
  await page.getByRole("menuitem", { name: t("analyses.row.trash") }).click();
  await page
    .getByRole("dialog", { name: t("analyses.trash.confirmTitle") })
    .getByRole("button", { name: t("analyses.trash.confirm") })
    .click();
  await expect(page.getByText(t("analyses.list.trashed", { title }))).toBeVisible();
  await page.route(/\/analyses\/[^/]+\/restore$/, (route) =>
    route.fulfill({
      status: 500,
      json: { error: { code: "internal", message: "broken" } },
    }),
  );
  const refused = page.waitForResponse(/\/restore$/);
  await page.getByRole("button", { name: t("common.undo"), exact: true }).click();
  expect((await refused).status()).toBe(500);
  await page.waitForTimeout(1500);
  const alerts = (await page.getByRole("alert").allInnerTexts()).filter((x) => x.trim() !== "");
  expect(alerts.length, "Undo failed and nothing says so").toBeGreaterThan(0);
});

test("DATA-22 'Add to dashboard' never adds to a dashboard that is not shown", async ({ page }) => {
  const owner = await Api.owner();
  const source = await owner.createSqliteSource(unique("Hunt add"), salesDb());
  const board = unique("Hunt chosen board");
  const id = await owner.createDashboard({
    schemaVersion: 1,
    title: board,
    variables: [],
    panels: [],
  });
  await signInOwner(page);
  await page.goto(`/explore?source=${source}`);
  const { writeAndRun } = await import("./data-help");
  await writeAndRun(page, "add-me");
  await page
    .getByRole("complementary", { name: t("explore.aside") })
    .getByRole("button", { name: t("explore.addToDashboard") })
    .click();
  const add = page.getByRole("dialog", { name: t("explore.add.title") });
  const { selectOption } = await import("../support/select");
  const pick = add.getByLabel(t("explore.add.dashboard"), { exact: true });
  await add.getByRole("searchbox").fill(board);
  await selectOption(pick, { label: board });
  await add.getByRole("searchbox").fill("nothing-is-called-this");
  await expect(pick).not.toContainText(board);
  const shown = await pick.innerText();
  await add.getByRole("button", { name: t("explore.add.submit") }).click();
  await page.waitForTimeout(2500);
  const stored = (await (
    await owner.context.get(`/api/orgs/${owner.orgId}/dashboards/${id}`)
  ).json()) as { model: { panels: unknown[] } };
  await owner.dispose();
  expect(
    stored.model.panels.length,
    `the panel went into "${board}" while the field showed "${shown}"`,
  ).toBe(0);
});
