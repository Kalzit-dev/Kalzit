import { join } from "node:path";
import type { Page } from "@playwright/test";
import { Api, unique } from "../support/api";
import { pattern, t } from "../support/i18n";
import { expectSelectValue, selectOption } from "../support/select";
import { boltTarget, GRAPH_FIXTURE, serviceAddress } from "../support/services";
import { expect, signIn, signInOwner, test } from "../support/test";
import { result, runButton, salesDb, sourceSelect } from "./data-help";

test.use({ sentinels: false });
test.beforeEach(({ consoleGuard }) => consoleGuard.allow(/./));

const name = (page: Page) => page.getByLabel(t("datasources.form.name"), { exact: true });
const field = (page: Page, key: string) =>
  page.getByRole("textbox", { name: new RegExp(`^${t(`datasources.settings.${key}`)}( \\(|$)`) });
const testButton = (page: Page) =>
  page.getByRole("button", { name: t("datasources.health.test"), exact: true }).first();
const health = (page: Page) => page.locator(".ds-health-region");
const h1 = (page: Page, text: string) =>
  page.getByRole("heading", { level: 1, name: text, exact: true });
const idOf = (page: Page) => new URL(page.url()).pathname.split("/").pop() ?? "";

async function trashAndUndo(page: Page) {
  await page.getByRole("button", { name: t("datasources.edit.trash"), exact: true }).click();
  await page
    .getByRole("dialog", { name: t("datasources.delete.title") })
    .getByRole("button", { name: t("datasources.delete.confirm") })
    .click();
  await expect(page).toHaveURL(/\/data-sources$/);
  await page.getByRole("button", { name: t("common.undo"), exact: true }).click();
}

test("DATA-C8 control: a file source from the form to a result, a wrong path, trash and undo", async ({
  page,
}) => {
  const owner = await Api.owner();
  const mine = unique("Hunt file");
  const path = join(process.env.KALZIT_E2E_FILES ?? "", "regions.csv");
  await signInOwner(page);
  await page.goto("/data-sources/new?kind=file");
  await name(page).fill(mine);
  const box = page.getByLabel(t("datasources.settings.path"), { exact: true });
  await box.fill(path);
  await testButton(page).click();
  await expect(health(page)).toContainText(pattern("datasources.health.ok"));
  await page.getByRole("button", { name: t("datasources.form.create"), exact: true }).click();
  await expect(h1(page, mine)).toBeVisible();
  const id = idOf(page);
  await box.fill(path.replace("regions.csv", "missing.csv"));
  await expect(health(page)).not.toContainText(pattern("datasources.health.ok"));
  const refused = page.waitForResponse(/\/datasources\/test$/);
  await testButton(page).click();
  await refused;
  await expect(health(page)).toContainText(/file|path/i);
  await expect(health(page)).not.toContainText(pattern("datasources.health.ok"));
  await box.fill(path);
  await name(page).fill(`${mine} two`);
  await page.getByRole("button", { name: t("datasources.form.save"), exact: true }).click();
  await expect(h1(page, `${mine} two`)).toBeVisible();
  await page.goto(`/explore?source=${id}`);
  await runButton(page).click();
  await expect(result(page).first()).toContainText("amount");
  await page.goto(`/data-sources/${id}`);
  await trashAndUndo(page);
  await expect
    .poll(async () =>
      (await owner.context.get(`/api/orgs/${owner.orgId}/datasources/${id}`)).status(),
    )
    .toBe(200);
  await owner.dispose();
});

test("DATA-C9 control: Neo4j from the form, a wrong password, an edit, trash and undo", async ({
  page,
}) => {
  const owner = await Api.owner();
  const mine = unique("Hunt neo form");
  const { host, port } = boltTarget(serviceAddress("KALZIT_E2E_NEO4J"));
  await signInOwner(page);
  await page.goto("/data-sources/new?kind=neo4j");
  await name(page).fill(mine);
  await field(page, "host").fill(host);
  await field(page, "port").fill(String(port));
  await field(page, "user").fill(GRAPH_FIXTURE.neo4jUser);
  const password = page.locator('input[type="password"]').first();
  await password.fill("wrong");
  await testButton(page).click();
  await expect(health(page)).toContainText(t("datasources.health.failed"), { timeout: 30_000 });
  await password.fill(GRAPH_FIXTURE.neo4jPassword);
  await testButton(page).click();
  await expect(health(page)).toContainText(pattern("datasources.health.ok"), { timeout: 30_000 });
  await page.getByRole("button", { name: t("datasources.form.create"), exact: true }).click();
  await expect(h1(page, mine)).toBeVisible();
  const id = idOf(page);
  await name(page).fill(`${mine} two`);
  await page.getByRole("button", { name: t("datasources.form.save"), exact: true }).click();
  await expect(h1(page, `${mine} two`)).toBeVisible();
  await testButton(page).click();
  await expect(health(page)).toContainText(pattern("datasources.health.ok"), { timeout: 30_000 });
  await trashAndUndo(page);
  await expect
    .poll(async () =>
      (await owner.context.get(`/api/orgs/${owner.orgId}/datasources/${id}`)).status(),
    )
    .toBe(200);
  await owner.dispose();
});

test("DATA-C10 control: access to one source given and taken back in its dialog", async ({
  page,
  browser,
}) => {
  const owner = await Api.owner();
  const person = await owner.createMember(unique("Hunt Reader"), "viewer");
  const given = unique("Hunt given");
  const id = await owner.createSqliteSource(given, salesDb());
  await owner.dispose();
  await signInOwner(page);
  await page.goto(`/data-sources/${id}`);
  await page.getByRole("button", { name: t("datasources.drawer.manageAccess") }).click();
  const dialog = page.getByRole("dialog", { name: t("admin.access.title", { name: given }) });
  await expect(dialog).toBeVisible();
  const label = t("admin.common.nameAndEmail", { name: person.name, email: person.email });
  await selectOption(dialog.getByLabel(t("admin.subject.user"), { exact: true }), { label });
  await dialog.getByRole("button", { name: t("admin.access.add"), exact: true }).click();
  const remove = dialog.getByRole("button", {
    name: t("admin.access.removeNamed", { name: person.name }),
  });
  await expect(remove).toBeVisible();
  const other = await browser.newContext();
  const theirs = await other.newPage();
  await signIn(theirs, person.email, person.password);
  await theirs.goto(`/explore?source=${id}`);
  await expect(sourceSelect(theirs)).toContainText(given);
  await remove.click();
  await expect(remove).toHaveCount(0);
  await theirs.goto("/explore");
  await expect(theirs.getByRole("heading", { name: t("explore.forbidden.title") })).toBeVisible();
  await other.close();
});

test("DATA-C11 control: the catalog's refresh interval changes at once and Undo brings it back", async ({
  page,
}) => {
  await signInOwner(page);
  await page.goto("/admin/server/plugins#catalog");
  const hours = page.getByLabel(t("plugins.catalog.interval"), { exact: true });
  await expect(hours).toBeVisible();
  const before = (await hours.getAttribute("value")) ?? "";
  const next = before === "72" ? "168" : "72";
  await selectOption(hours, next);
  await expectSelectValue(hours, next);
  await page.getByRole("button", { name: t("common.undo"), exact: true }).first().click();
  await expectSelectValue(hours, before);
});

test("DATA-26 Enter and Tab in the catalog's address save it once, without an error", async ({
  page,
}) => {
  await signInOwner(page);
  const answers: number[] = [];
  page.on("response", (response) => {
    if (response.request().method() === "PATCH" && /catalog_url/.test(response.url()))
      answers.push(response.status());
  });
  await page.route(/\/admin\/settings\/plugins\.catalog_url/, async (route) => {
    await new Promise((done) => setTimeout(done, 1200));
    await route.continue().catch(() => undefined);
  });
  await page.goto("/admin/server/plugins#catalog");
  const url = page.getByLabel(t("plugins.catalog.url"), { exact: true });
  const host = unique("hunt").toLowerCase().replace(/[^a-z0-9]/g, "");
  await url.fill(`https://${host}.example.test/index.json`);
  await url.press("Enter");
  await page.waitForTimeout(200);
  await url.press("Tab");
  await expect.poll(() => answers.length, { message: "control: the address was sent" }).toBeGreaterThan(0);
  await page.waitForTimeout(2500);
  expect(answers[0], "control: the address is stored").toBe(200);
  const alerts = (await page.getByRole("alert").allInnerTexts()).filter((x) => x.trim() !== "");
  expect({ answers, alerts }, "the stored address is sent again and refused").toEqual({
    answers: [200],
    alerts: [],
  });
});
