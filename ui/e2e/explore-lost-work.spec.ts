import { join } from "node:path";
import type { Locator, Page } from "@playwright/test";
import { Api, fixturesDir, OWNER, unique } from "./support/api";
import { t } from "./support/i18n";
import { aiInUse } from "./support/mocks";
import { selectOption } from "./support/select";
import { boltTarget, GRAPH_FIXTURE, serviceAddress } from "./support/services";
import { expect, signInOwner, test } from "./support/test";
import { fillQuery } from "./support/ui";

/**
 * What is written in Explore and its editors stays until someone lets it go, and a result, a
 * count, a summary or a test speaks only for what it was made from (bug hunt 0.9.2; the ids are
 * those of its findings).
 */

test.use({ viewport: { width: 1600, height: 1400 } });

const marker = (text: string) => `SELECT '${text}' AS marker`;

/** A new SQLite source with the sales fixture. */
async function source(owner: Api, label: string): Promise<{ id: string; name: string }> {
  const name = unique(label);
  return { name, id: await owner.createSqliteSource(name, join(fixturesDir(), "sales.db")) };
}

const model = (title: string, datasourceId: string, sql: string) => ({
  schemaVersion: 1,
  title,
  timeRange: null,
  targets: [{ refId: "A", datasourceId, query: { sql } }],
  steps: [],
  visualization: { type: "table", options: {}, fieldConfig: {} },
});

const result = (page: Page): Locator =>
  page.getByRole("region", { name: t("explore.result"), exact: true });
const shown = (page: Page, text: string) => result(page).getByText(text, { exact: true }).first();
const runButton = (page: Page) => page.getByRole("button", { name: t("explore.run"), exact: true });
const editor = (page: Page) => page.locator(".cm-content").first();
const sourceSelect = (page: Page) => page.getByLabel(t("explore.datasource"), { exact: true });
const heading = (page: Page, title: string) =>
  page.getByRole("heading", { level: 1, name: title, exact: true });
const discard = (page: Page) => page.getByRole("dialog", { name: t("analyses.leave.title") });

/** Writes a query and closes the completion list, as a person does before going on. */
async function write(page: Page, sql: string): Promise<void> {
  await fillQuery(page, sql);
  await page.keyboard.press("Escape");
}

async function writeAndRun(page: Page, text: string): Promise<void> {
  await write(page, marker(text));
  await runButton(page).click();
  await expect(shown(page, text)).toBeVisible();
}

test("Back to another analysis asks before unsaved changes go (DATA-1)", async ({ page }) => {
  const owner = await Api.owner();
  const { id } = await source(owner, "Lost work");
  const [one, two] = [unique("Analysis one"), unique("Analysis two")];
  const first = await owner.createAnalysis(model(one, id, marker("stored-one")));
  await owner.createAnalysis(model(two, id, marker("stored-two")));
  await owner.dispose();
  await signInOwner(page);
  await page.goto(`/explore?analysis=${first}`);
  await expect(heading(page, one)).toBeVisible();
  await page.getByRole("button", { name: t("analyses.explore.open"), exact: true }).click();
  const dialog = page.getByRole("dialog", { name: t("analyses.open.title") });
  await dialog.getByRole("combobox", { name: t("analyses.list.search") }).fill(two);
  await dialog.getByRole("option", { name: new RegExp(two) }).click();
  await expect(shown(page, "stored-two")).toBeVisible();
  await write(page, marker("unsaved-work"));
  await expect(page.getByText(t("analyses.explore.changed"), { exact: true })).toBeVisible();
  await page.goBack();
  await discard(page)
    .getByRole("button", { name: t("analyses.leave.stay") })
    .click();
  await expect(editor(page)).toContainText("unsaved-work");
  await expect(heading(page, two)).toBeVisible();
});

test("the trail to Explore keeps the changes, and Back from there asks (DATA-1)", async ({
  page,
  glitches,
}) => {
  glitches.allow("duplicate-request", /\/opens/, "the test opens the same analysis twice");
  const owner = await Api.owner();
  const { id } = await source(owner, "Lost work");
  const title = unique("Analysis trail");
  const analysis = await owner.createAnalysis(model(title, id, marker("stored-one")));
  await owner.dispose();
  await signInOwner(page);
  await page.goto(`/explore?analysis=${analysis}`);
  await expect(shown(page, "stored-one")).toBeVisible();
  await write(page, marker("unsaved-work"));
  await page
    .getByRole("navigation", { name: t("shell.breadcrumbs") })
    .getByRole("link", { name: t("explore.title"), exact: true })
    .click();
  await expect(heading(page, title)).toHaveCount(0);
  await expect(editor(page)).toContainText("unsaved-work");
  await page.goBack();
  await discard(page)
    .getByRole("button", { name: t("analyses.leave.discard") })
    .click();
  await expect(heading(page, title)).toBeVisible();
  await expect(editor(page)).toContainText("stored-one");
});

test("a panel is named after the source its result came from (DATA-2)", async ({ page }) => {
  const owner = await Api.owner();
  const a = await source(owner, "Result source");
  const b = await source(owner, "Other source");
  await signInOwner(page);
  await page.goto(`/explore?source=${a.id}`);
  await writeAndRun(page, "from-the-first");
  await selectOption(sourceSelect(page), { label: b.name });
  await expect(sourceSelect(page)).toContainText(b.name);
  await result(page)
    .getByRole("button", { name: t("explore.addToDashboard") })
    .click();
  const dialog = page.getByRole("dialog", { name: t("explore.add.title") });
  await dialog.getByLabel(t("explore.add.new")).check();
  await dialog.getByLabel(t("dashboards.new.titleLabel")).fill(unique("Named board"));
  await dialog.getByRole("button", { name: t("explore.add.submit") }).click();
  await expect(page).toHaveURL(/\/dashboards\/[0-9a-f-]+/);
  await expect(page.getByRole("article", { name: a.name, exact: true })).toBeVisible();
  await owner.dispose();
});

test("a copied link opens with the time range on screen (DATA-4)", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const owner = await Api.owner();
  const { id } = await source(owner, "Shared range");
  const analysis = await owner.createAnalysis(model(unique("Shared"), id, marker("shared")));
  await owner.dispose();
  await signInOwner(page);
  await page.goto(`/explore?analysis=${analysis}`);
  await expect(shown(page, "shared")).toBeVisible();
  const range = (key: string) =>
    page.getByRole("button", {
      name: new RegExp(`^${t("dashboards.time.buttonLabel", { range: t(key) })}`),
    });
  await range("dashboards.time.last1h").click();
  await page.getByRole("button", { name: t("dashboards.time.last7d"), exact: true }).click();
  await expect(range("dashboards.time.last7d")).toBeVisible();
  await page.getByRole("button", { name: t("explore.bar.copyLink"), exact: true }).click();
  await expect(page.getByText(t("explore.share.copied"))).toBeVisible();
  await page.goto(await page.evaluate(() => navigator.clipboard.readText()));
  await expect(editor(page)).toContainText("shared");
  await expect(range("dashboards.time.last7d")).toBeVisible();
});

test("an analysis opens as it is stored now (DATA-5)", async ({ page, glitches }) => {
  glitches.allow("duplicate-request", /\/opens/, "the test opens the same analysis twice");
  const owner = await Api.owner();
  const { id } = await source(owner, "Stored now");
  const title = unique("Stored now");
  const analysis = await owner.createAnalysis(model(title, id, marker("version-one")));
  await signInOwner(page);
  await page.goto(`/explore?analysis=${analysis}`);
  await expect(shown(page, "version-one")).toBeVisible();
  await page
    .getByRole("navigation", { name: t("nav.label") })
    .getByRole("link", { name: t("analyses.nav"), exact: true })
    .click();
  await expect(page).toHaveURL(/\/explore\/saved/);
  const put = await owner.context.put(`/api/orgs/${owner.orgId}/analyses/${analysis}`, {
    data: { model: model(title, id, marker("version-two")), version: 1 },
  });
  expect(put.status()).toBe(200);
  await owner.dispose();
  await page.getByRole("searchbox", { name: t("analyses.list.search") }).fill(title);
  await page
    .getByRole("link", { name: t("analyses.row.openNamed", { title }), exact: true })
    .click();
  await expect(shown(page, "version-two")).toBeVisible();
  await expect(editor(page)).toContainText("version-two");
});

test("a query loaded from the history can be taken back (DATA-7)", async ({ page }) => {
  const owner = await Api.owner();
  const { id } = await source(owner, "History");
  await owner.dispose();
  await signInOwner(page);
  await page.goto(`/explore?source=${id}`);
  const ran = unique("ran").replaceAll(" ", "-");
  await writeAndRun(page, ran);
  await write(page, marker("long-draft-not-run"));
  await page.getByRole("button", { name: t("explore.history.button"), exact: true }).click();
  await page
    .getByRole("button", { name: new RegExp(`^${t("explore.history.load")}.*${ran}`) })
    .first()
    .click();
  await expect(editor(page)).toContainText(ran);
  await page.getByRole("button", { name: t("common.undo"), exact: true }).click();
  await expect(editor(page)).toContainText("long-draft-not-run");
});

test("a session that ends keeps the query being written (DATA-9)", async ({
  page,
  consoleGuard,
}) => {
  // The browser writes the refused requests into its log.
  consoleGuard.allow(/401/);
  const owner = await Api.owner();
  const { id } = await source(owner, "Session");
  const title = unique("Session");
  const analysis = await owner.createAnalysis(model(title, id, marker("stored")));
  await owner.dispose();
  await signInOwner(page);
  await page.goto(`/explore?analysis=${analysis}`);
  await expect(shown(page, "stored")).toBeVisible();
  await write(page, marker("half-an-hour-of-work"));
  await page.context().clearCookies();
  await runButton(page).click();
  await page.getByLabel(t("access.login.email")).fill(OWNER.email);
  await page.getByLabel(t("access.login.password"), { exact: true }).fill(OWNER.password);
  await page.getByRole("button", { name: t("access.login.submit") }).click();
  await expect(heading(page, title)).toBeVisible();
  await expect(editor(page)).toContainText("half-an-hour-of-work");
  await expect(page.getByText(t("analyses.explore.changed"), { exact: true })).toBeVisible();
});

test.describe("the pattern builder", () => {
  const mode = (page: Page, form: string) =>
    page
      .getByRole("radiogroup", { name: t("datasources.editor.pattern.mode") })
      .getByRole("radio", { name: form, exact: true });

  async function shop(): Promise<string> {
    const owner = await Api.owner();
    const { host, port } = boltTarget(serviceAddress("KALZIT_E2E_NEO4J"));
    const id = await owner.createSource(
      unique("Pattern shop"),
      "neo4j",
      { host, port, user: GRAPH_FIXTURE.neo4jUser },
      { password: GRAPH_FIXTURE.neo4jPassword },
    );
    await owner.dispose();
    return id;
  }

  test("a count does not stand beside another pattern (DATA-23)", async ({ page }) => {
    const id = await shop();
    await signInOwner(page);
    await page.goto(`/explore?source=${id}`);
    await mode(page, t("datasources.editor.pattern.pattern")).check({ force: true });
    await page
      .getByRole("list", { name: t("graphPatterns.empty.labels") })
      .getByRole("button", { name: /^Customer/ })
      .click();
    await page.getByRole("button", { name: t("graphPatterns.count.button"), exact: true }).click();
    const counted = page.locator(".pattern__counted");
    await expect(counted).toHaveText(t("graphPatterns.count.done", { count: "5" }));
    await selectOption(page.locator(".pattern__side").getByRole("combobox").first(), "Order");
    await expect(page.locator(".pattern__text")).toContainText("Order");
    await expect(counted).toHaveText("");
  });

  test("several labels can be typed without a schema (DATA-24)", async ({ page, consoleGuard }) => {
    // Nothing listens at the source's address.
    consoleGuard.allow(/50[0-9]/);
    const owner = await Api.owner();
    const id = await owner.createSource(
      unique("No schema"),
      "neo4j",
      { host: "127.0.0.1", port: 1, user: "reader" },
      { password: "secret" },
    );
    await owner.dispose();
    await signInOwner(page);
    await page.goto(`/explore?source=${id}`);
    await mode(page, t("datasources.editor.pattern.pattern")).check({ force: true });
    await page
      .locator(".pattern-empty")
      .getByRole("button", { name: t("graphPatterns.bar.addNode"), exact: true })
      .click();
    const type = page
      .locator(".pattern__side")
      .getByRole("textbox", { name: t("graphPatterns.panel.type"), exact: true });
    await type.pressSequentially("Person, Company");
    await expect(type).toHaveValue("Person, Company");
  });

  test("text typed while it is read into a pattern stays (DATA-25)", async ({ page }) => {
    const id = await shop();
    await signInOwner(page);
    let answer = () => {};
    const held = new Promise<void>((resolve) => {
      answer = resolve;
    });
    await page.route(/\/patterns\/parse$/, async (route) => {
      await held;
      await route.continue();
    });
    await page.goto(`/explore?source=${id}`);
    await mode(page, "Cypher").check({ force: true });
    await write(page, "MATCH (c:Customer) RETURN c");
    const open = page.getByRole("button", {
      name: t("datasources.editor.pattern.open"),
      exact: true,
    });
    const answered = page.waitForResponse(/\/patterns\/parse$/);
    await open.click();
    await write(page, "MATCH (o:Order) WHERE o.total > 100 RETURN o");
    answer();
    await (await answered).finished();
    // The answer has been dealt with once the action is free again.
    await expect(open).toBeEnabled();
    await expect(editor(page)).toContainText("o.total > 100");
  });
});

test("a summary goes with the result it is about (DATA-32)", async ({ page }) => {
  const owner = await Api.owner();
  const { id } = await source(owner, "Summary");
  await owner.dispose();
  await signInOwner(page);
  await aiInUse(page);
  await page.route(/\/ai\/datasources(\?.*)?$/, (route) =>
    route.fulfill({ json: { items: [{ datasourceId: id, readable: true, excludedFields: [] }] } }),
  );
  const events: [string, unknown][] = [
    [
      "meta",
      {
        provider: { name: "Local gateway", kind: "openai", model: "model-1", host: "127.0.0.1" },
        results: [],
      },
    ],
    ["text", { text: "Summary about old-result." }],
    ["done", { usage: { inputTokens: 1, outputTokens: 1 } }],
  ];
  await page.route(/\/ai\/summarize$/, (route) =>
    route.fulfill({
      contentType: "text/event-stream",
      body: events
        .map(([event, data]) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
        .join(""),
    }),
  );
  await page.goto(`/explore?source=${id}`);
  await writeAndRun(page, "old-result");
  await page.getByRole("button", { name: t("ai.call.summarize"), exact: true }).click();
  const card = page.getByRole("region", { name: t("ai.call.summaryTitleExplore") });
  await expect(card).toContainText("Summary about old-result.");
  await writeAndRun(page, "new-result");
  await expect(card).toHaveCount(0);
});

test("a passed connection test speaks only for the address it tested (DATA-33)", async ({
  page,
}) => {
  await signInOwner(page);
  await page.route(/\/ai\/provider-test$/, (route) =>
    route.fulfill({ json: { ok: true, latencyMs: 12, reply: "OK" } }),
  );
  await page.goto("/admin/server/ai");
  await page
    .getByRole("button", { name: t("ai.admin.providers.add") })
    .first()
    .click();
  const dialog = page.getByRole("dialog", { name: t("ai.admin.dialog.addTitle") });
  await dialog.getByLabel(t("ai.admin.dialog.name")).fill("Gateway");
  await dialog.getByLabel(t("ai.admin.dialog.baseUrl")).fill("http://tested.example.test/v1");
  await dialog.getByLabel(t("ai.admin.dialog.model"), { exact: true }).fill("m");
  await dialog.getByRole("button", { name: t("ai.admin.dialog.test") }).click();
  const passed = dialog.getByText(t("ai.admin.dialog.testOk"));
  await expect(passed).toBeVisible();
  await dialog.getByLabel(t("ai.admin.dialog.baseUrl")).fill("http://another.example.test/v1");
  await expect(passed).toHaveCount(0);
});
