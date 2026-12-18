import { join } from "node:path";
import { Api, fixturesDir, unique } from "./support/api";
import { t } from "./support/i18n";
import { enableSwitches } from "./support/switches";
import { expect, signInOwner, test } from "./support/test";

/**
 * The rebuilt alerting (board Redesign089), behind the alerting switch until the area is done:
 * the tabs in two groups, the rule list with four columns and the rule as a sentence (frame 10,
 * D8), and its states (frame 17).
 */

let owner: Api;

test.beforeAll(async () => {
  owner = await Api.owner();
});

test.afterAll(async () => {
  await owner.dispose();
});

/** A SQLite source with the fixture data, opted in to alerting. */
async function optedInSource(name: string): Promise<string> {
  const id = await owner.createSqliteSource(name, join(fixturesDir(), "sales.db"));
  const answer = await owner.context.put(`/api/orgs/${owner.orgId}/datasources/${id}/alerting`, {
    data: { enabled: true },
  });
  expect(answer.status()).toBe(200);
  return id;
}

async function createRule(name: string, sourceId: string, forSecs: number): Promise<string> {
  const answer = await owner.context.post(`/api/orgs/${owner.orgId}/alerting/rules`, {
    data: {
      name,
      datasourceId: sourceId,
      query: {
        query: { sql: "SELECT ts AS time, amount FROM sales WHERE $__timeFilter(ts)" },
        steps: [],
        variables: {},
      },
      reduce: { shape: "frame", function: "mean" },
      condition: { op: "gt", value: 400 },
      forSecs,
      labels: { team: "vertrieb" },
    },
  });
  expect(answer.status()).toBe(201);
  return ((await answer.json()) as { id: string }).id;
}

test("the tabs come in two groups and the list has four columns with the rule as a sentence", async ({
  page,
}) => {
  const sourceName = unique("Alerting Liste");
  const sourceId = await optedInSource(sourceName);
  const name = unique("Umsatz West über Ziel");
  await createRule(name, sourceId, 300);
  await enableSwitches(page, "alerting");
  await signInOwner(page);
  await page.goto("/alerting");

  await expect(page.getByText(t("alerting.rules.leadRedesign"))).toBeVisible();
  // Daily first, then after the divider the setup of the delivery (D8).
  const tabs = page.getByRole("navigation", { name: t("alerting.tabs") }).getByRole("link");
  await expect(tabs).toHaveText([
    new RegExp(`^${t("alerting.tab.rules")}`),
    new RegExp(`^${t("alerting.tab.silences")}`),
    new RegExp(`^${t("alerting.tab.history")}`),
    new RegExp(`^${t("alerting.tab.contactPoints")}`),
    new RegExp(`^${t("alerting.tab.policies")}`),
  ]);
  // "Stummschalten" is no longer in the page header.
  await expect(page.getByRole("link", { name: t("alerting.silences.add") })).toHaveCount(0);

  await page.getByRole("searchbox", { name: t("alerting.rules.search") }).fill(name);
  const table = page.getByRole("table");
  await expect(table.getByRole("columnheader")).toHaveText([
    t("alerting.rules.column.expand"),
    t("alerting.rules.column.state"),
    t("alerting.rules.column.rule"),
    t("alerting.list.col.since"),
    t("alerting.list.col.checked"),
    t("alerting.rules.column.actions"),
  ]);
  const row = page.getByRole("row").filter({ has: page.getByRole("link", { name }) });
  const what = t("alerting.list.frame", { fn: t("alerting.list.fn.mean") });
  const condition = t("alerting.sentence.op.gt", { value: "400" });
  const sentence = t("alerting.list.ruleFor", {
    what,
    condition,
    for: t("alerting.duration.minutes", { count: 5 }),
  });
  await expect(row).toContainText(`${sentence} · ${sourceName}`);

  // The filters are one choice among tags; one that matches nothing leaves a way back.
  await page.getByRole("button", { name: new RegExp(`^${t("alerting.state.paused")}`) }).click();
  await expect(page).toHaveURL(/state=paused/);
  await expect(page.getByText(t("alerting.rules.noMatch"))).toBeVisible();
  await page.getByRole("button", { name: t("alerting.list.reset") }).click();
  await expect(page).not.toHaveURL(/state=/);
  await expect(page.getByRole("searchbox", { name: t("alerting.rules.search") })).toHaveValue("");
  await expect(page.getByRole("link", { name })).toBeVisible();
});

test("a viewer reads the list with a note and no actions to change", async ({ pageAs }) => {
  const sourceId = await optedInSource(unique("Alerting Betrachter"));
  const name = unique("Umsatz Betrachter");
  await createRule(name, sourceId, 0);
  const viewer = await owner.createMember(unique("Vera Liste"), "viewer");
  const page = await pageAs(viewer.email, viewer.password);
  await enableSwitches(page, "alerting");
  await page.goto("/alerting");
  await expect(page.getByText(t("alerting.list.readOnly"))).toBeVisible();
  await expect(page.getByRole("link", { name: t("alerting.rules.add") })).toHaveCount(0);
  await page.getByRole("searchbox", { name: t("alerting.rules.search") }).fill(name);
  await expect(page.getByRole("link", { name })).toBeVisible();
});

test("without rules the list shows the first steps with their state", async ({ page }) => {
  await optedInSource(unique("Alerting Erste Schritte"));
  // The shared server has rules of other tests; this organization's list answers empty.
  await page.route(/\/api\/orgs\/[^/]+\/alerting\/rules(\?|$)/, (route) =>
    route.request().method() === "GET"
      ? route.fulfill({ json: { items: [], nextCursor: null } })
      : route.fallback(),
  );
  await enableSwitches(page, "alerting");
  await signInOwner(page);
  await page.goto("/alerting");
  const steps = page.getByRole("list", { name: t("alerting.list.firstSteps") });
  await expect(page.getByRole("heading", { name: t("alerting.empty.title") })).toBeVisible();
  await expect(steps.getByRole("listitem")).toHaveCount(3);
  await expect(steps.getByRole("listitem").first()).toContainText(t("alerting.list.stepDone"));
  const [before, after] = t("alerting.list.stepsDone", { done: "#" }).split("#");
  await expect(page.getByText(new RegExp(`^${before}[12]${after}$`))).toBeVisible();
  await expect(steps.getByRole("link", { name: t("alerting.rules.add") })).toBeVisible();
});

test("a list that does not load says so and offers a retry", async ({ page, consoleGuard }) => {
  // The refusal itself, which the browser logs as a failed resource.
  consoleGuard.allow(/status of 500 .*\/alerting\/rules/);
  await page.route(/\/api\/orgs\/[^/]+\/alerting\/rules(\?|$)/, (route) =>
    route.request().method() === "GET"
      ? route.fulfill({ status: 500, json: { error: { code: "internal", message: "internal" } } })
      : route.fallback(),
  );
  await enableSwitches(page, "alerting");
  await signInOwner(page);
  await page.goto("/alerting");
  await expect(page.getByRole("heading", { name: t("alerting.list.loadFailed") })).toBeVisible();
  await expect(page.getByRole("button", { name: t("common.retry") })).toBeVisible();
});

test("without the switch the rule list stays as it was", async ({ page }) => {
  await signInOwner(page);
  await page.goto("/alerting");
  await expect(page.getByRole("heading", { level: 1, name: t("alerting.title") })).toBeVisible();
  await expect(page.getByText(t("alerting.rules.lead"))).toBeVisible();
  await expect(
    page.getByRole("columnheader", { name: t("alerting.list.col.checked") }),
  ).toHaveCount(0);
});
