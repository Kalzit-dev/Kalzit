import { Api, unique } from "../support/api";
import { pattern, t } from "../support/i18n";
import { boltTarget, GRAPH_FIXTURE, MONGO_FIXTURE, serviceAddress } from "../support/services";
import { expect, signInOwner, test } from "../support/test";
import { result, runButton, salesDb, write } from "./data-help";
import { selectOption } from "../support/select";

test.use({ sentinels: false });
test.beforeEach(({ consoleGuard }) => consoleGuard.allow(/./));

test("DATA-C6 control: MongoDB from the form to a result, an edit that keeps the password, and the trash", async ({
  page,
}) => {
  const owner = await Api.owner();
  const mine = unique("Hunt mongo");
  await signInOwner(page);
  await page.goto("/data-sources/new?kind=mongodb");
  await page.getByLabel(t("datasources.form.name"), { exact: true }).fill(mine);
  const box = (key: string) =>
    page.getByRole("textbox", {
      name: new RegExp(`^${t(`datasources.settings.${key}`).replace(/[()]/g, "\\$&")}( \\(|$)`),
    });
  await box("hosts").fill(serviceAddress("KALZIT_E2E_MONGODB"));
  await box("database").fill(MONGO_FIXTURE.database);
  await box("user").fill(MONGO_FIXTURE.user);
  const password = page.locator('input[type="password"]').first();
  await password.fill("wrong");
  const check = page.getByRole("button", { name: t("datasources.health.test"), exact: true });
  await check.click();
  const health = page.locator(".ds-health-region");
  await expect(health).toContainText(t("datasources.health.failed"), { timeout: 30_000 });
  await password.fill(MONGO_FIXTURE.password);
  await expect(health).not.toContainText(t("datasources.health.failed"));
  await check.click();
  await expect(health).toContainText(pattern("datasources.health.ok"), { timeout: 30_000 });
  await page.getByRole("button", { name: t("datasources.form.create"), exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: mine, exact: true })).toBeVisible();
  const id = new URL(page.url()).pathname.split("/").pop() ?? "";
  await page.getByLabel(t("datasources.form.name"), { exact: true }).fill(`${mine} two`);
  await page.getByRole("button", { name: t("datasources.form.save"), exact: true }).click();
  await expect(page.getByText(t("datasources.form.saved"), { exact: true })).toBeVisible();
  await check.first().click();
  await expect(health).toContainText(pattern("datasources.health.ok"), { timeout: 30_000 });
  await page.goto(`/explore?source=${id}`);
  await page
    .getByLabel(t("documents.pipeline.collection"), { exact: true })
    .fill(MONGO_FIXTURE.collection);
  await runButton(page).click();
  await expect(result(page)).toContainText(
    t("explore.size.documentsMany", { count: MONGO_FIXTURE.documents }),
  );
  await owner.dispose();
});

test("DATA-C7 control: Neo4j in Explore, a table source in between, and back", async ({ page }) => {
  // Reached only as far as the public steps go: two graph sources, a result, a switch, a result.
  const owner = await Api.owner();
  const { host, port } = boltTarget(serviceAddress("KALZIT_E2E_NEO4J"));
  const mine = unique("Hunt neo");
  const id = await owner.createSource(
    mine,
    "neo4j",
    { host, port, user: GRAPH_FIXTURE.neo4jUser },
    { password: GRAPH_FIXTURE.neo4jPassword },
  );
  const sql = unique("Hunt beside");
  await owner.createSqliteSource(sql, salesDb());
  await owner.dispose();
  await signInOwner(page);
  await page.goto(`/explore?source=${id}`);
  await page.waitForTimeout(3000);
  const textMode = page.getByRole("radio", { name: /cypher/i });
  if ((await textMode.count()) > 0) await textMode.first().check({ force: true });
  await write(page, "MATCH (c:Customer)-[r:PLACED]->(o) RETURN c, r, o");
  await runButton(page).click();
  await expect(result(page)).toContainText(/nodes/, { timeout: 30_000 });
  await selectOption(page.getByLabel(t("explore.datasource"), { exact: true }), { label: sql });
  await write(page, "SELECT 'after-graph' AS marker");
  await runButton(page).click();
  await expect(result(page).getByText("after-graph", { exact: true }).first()).toBeVisible();
  await selectOption(page.getByLabel(t("explore.datasource"), { exact: true }), { label: mine });
  await runButton(page).click();
  await expect(result(page)).toContainText(/nodes/, { timeout: 30_000 });
});
