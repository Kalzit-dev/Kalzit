import {
  alerting,
  bar,
  blip,
  changeRule,
  openRule,
  optIn,
  quiet,
  readRule,
  rule,
  ruleInput,
  saveButton,
  source,
  threshold,
  tidy,
} from "./support/alerting";
import { Api, unique } from "./support/api";
import { t } from "./support/i18n";
import { expectSelectValue, selectOption } from "./support/select";
import { expect, signInOwner, test } from "./support/test";
import { fillQuery } from "./support/ui";

/**
 * What is typed in the rule editor stays, and what the editor shows belongs to it, whatever the
 * connection, the server or another person does meanwhile (bug hunt 0.9.2; the ids are those of
 * its findings).
 */

let owner: Api;
let sourceId: string;
test.beforeAll(async () => {
  owner = await Api.owner();
  sourceId = await source(owner);
});
test.afterAll(async () => {
  await tidy(owner);
  await owner.dispose();
});
test.beforeEach(({ consoleGuard }) => quiet(consoleGuard));

test("ALERTS-1 a colleague's save and a short loss of the connection keep the typed changes", async ({
  page,
}) => {
  const made = await rule(owner, sourceId);
  await signInOwner(page);
  await openRule(page, made.id);
  await threshold(page).fill("4321");
  await expect(bar(page)).toBeVisible();
  // Control: the loss of the connection alone keeps them.
  await blip(page, new RegExp(`/alerting/rules/${made.id}$`));
  await expect(threshold(page), "control: the connection alone keeps the change").toHaveValue(
    "4321",
  );
  await changeRule(owner, made.id, { description: "von jemand anderem" });
  await blip(page, new RegExp(`/alerting/rules/${made.id}$`));
  await expect(
    threshold(page),
    "the unsaved threshold is gone without a word after the connection came back",
  ).toHaveValue("4321");
});

test("ALERTS-1b pausing a rule in its editor and a short loss of the connection keep the typed changes", async ({
  page,
}) => {
  const made = await rule(owner, sourceId);
  await signInOwner(page);
  await openRule(page, made.id);
  await threshold(page).fill("4321");
  await page.getByRole("switch", { name: t("alerting.editor.active") }).click();
  await expect.poll(async () => (await readRule(owner, made.id)).paused).toBe(true);
  await expect(threshold(page), "control: pausing keeps the change").toHaveValue("4321");
  await blip(page, new RegExp(`/alerting/rules/${made.id}$`));
  await expect(
    threshold(page),
    "the unsaved threshold is gone after the person's own pause and a reconnect",
  ).toHaveValue("4321");
});

test("ALERTS-2 after a conflict, 'Load the saved version' lets the next save through", async ({
  page,
}) => {
  const made = await rule(owner, sourceId);
  await signInOwner(page);
  await openRule(page, made.id);
  await threshold(page).fill("11");
  await changeRule(owner, made.id, { description: "von jemand anderem" });
  await saveButton(page).click();
  const load = page.getByRole("button", { name: t("alerting.editor.conflictLoad") });
  await expect(load, "control: the conflict is shown").toBeVisible();
  await load.click();
  await expect(load).toHaveCount(0);
  await threshold(page).fill("22");
  await saveButton(page).click();
  await expect
    .poll(async () => (await readRule(owner, made.id)).condition.value, {
      message: "the change made on the loaded version is refused as a conflict again",
    })
    .toBe(22);
});

test("ALERTS-3 a failed 'Save mine anyway' says that it failed", async ({ page }) => {
  const made = await rule(owner, sourceId);
  await signInOwner(page);
  await openRule(page, made.id);
  await threshold(page).fill("11");
  await changeRule(owner, made.id, { description: "von jemand anderem" });
  await saveButton(page).click();
  const over = page.getByRole("button", { name: t("alerting.editor.conflictOverwrite") });
  await expect(over, "control: the conflict is shown").toBeVisible();
  let asked = 0;
  await page.route(new RegExp(`/alerting/rules/${made.id}$`), (route) => {
    if (route.request().method() !== "PUT") return route.fallback();
    asked += 1;
    return route.fulfill({
      status: 500,
      json: { error: { code: "internal", message: "internal error" } },
    });
  });
  await over.click();
  await expect.poll(() => asked, { message: "control: the save went out" }).toBe(1);
  await expect(page.getByText(t("errors.internal")), "the page says that it failed").toBeVisible();
  await expect(over, "both ways out stay").toBeVisible();
});

test("ALERTS-4 what is typed while a rule is being saved stays", async ({ page }) => {
  const made = await rule(owner, sourceId);
  await signInOwner(page);
  await openRule(page, made.id);
  await page.route(new RegExp(`/alerting/rules/${made.id}$`), async (route) => {
    if (route.request().method() === "PUT") await new Promise((r) => setTimeout(r, 2_500));
    await route.fallback();
  });
  await threshold(page).fill("11");
  await saveButton(page).click();
  const description = page.getByLabel(t("alerting.editor.description"), { exact: true });
  await description.fill("getippt beim Speichern");
  await expect(description, "control: the field takes the text").toHaveValue(
    "getippt beim Speichern",
  );
  await expect.poll(async () => (await readRule(owner, made.id)).condition.value).toBe(11);
  await expect(saveButton(page), "the save is over").not.toHaveAttribute("aria-busy", "true");
  await expect(description, "the text typed during the save is gone").toHaveValue(
    "getippt beim Speichern",
  );
});

test("ALERTS-5 a late preview of the old source leaves the new source's result kind", async ({
  page,
}) => {
  const mongo = await owner.createSource(
    unique("Mongo"),
    "mongodb",
    { hosts: "127.0.0.1:9", database: "shop" },
    {},
  );
  await optIn(owner, mongo);
  await signInOwner(page);
  await page.goto("/alerting/rules/new");
  const pick = page.getByLabel(t("alerting.editor.source"), { exact: true });
  await selectOption(pick, { value: sourceId });
  await fillQuery(page, "SELECT 5 AS amount");
  await page.keyboard.press("Escape");
  await page.route(/\/alerting\/.*preview/, async (route) => {
    const answer = await route.fetch();
    await new Promise((r) => setTimeout(r, 3_000));
    await route.fulfill({ response: answer });
  });
  await page.getByRole("button", { name: t("alerting.preview.run") }).click();
  await selectOption(pick, { value: mongo });
  const yields = page.getByText(
    t("alerting.editor.yields", { what: t("alerting.editor.shapeWord.documents") }),
  );
  await expect(yields, "control: the new source yields documents").toBeVisible();
  await expect(page.getByText(/^Evaluated at/)).toBeVisible({ timeout: 15_000 });
  await expect(yields, "the old source's answer changed the kind of the new source").toBeVisible();
});

test("ALERTS-6 a rule from a panel of a document source reduces documents", async ({ page }) => {
  const mongo = await owner.createSource(
    unique("Mongo"),
    "mongodb",
    { hosts: "127.0.0.1:9", database: "shop" },
    {},
  );
  await optIn(owner, mongo);
  const dashboard = await owner.createDashboard({
    schemaVersion: 1,
    title: unique("Dokumente"),
    timeRange: { from: "now-6h", to: "now" },
    variables: [],
    panels: [
      {
        id: "p1",
        type: "table",
        title: "Orders",
        grid: { x: 0, y: 0, w: 12, h: 8 },
        targets: [
          {
            refId: "A",
            datasourceId: mongo,
            query: { operation: "find", collection: "orders", filter: {} },
          },
        ],
      },
    ],
  });
  await signInOwner(page);
  await page.goto(`/alerting/rules/new?dashboard=${dashboard}&panel=p1`);
  await expect(threshold(page)).toBeVisible();
  await expectSelectValue(page.getByLabel(t("alerting.editor.source"), { exact: true }), mongo);
  await expect(
    page.getByText(t("alerting.editor.yields", { what: t("alerting.editor.shapeWord.documents") })),
    "a rule made from a document panel starts as one for tables",
  ).toBeVisible();
});

test("ALERTS-7 a rule from a panel with a constant variable can be evaluated", async ({ page }) => {
  const dashboard = await owner.createDashboard({
    schemaVersion: 1,
    title: unique("Konstante"),
    timeRange: { from: "now-6h", to: "now" },
    variables: [{ name: "gebiet", type: "constant", current: { value: "Nord" } }],
    panels: [
      {
        id: "p1",
        type: "table",
        title: "Konstante",
        grid: { x: 0, y: 0, w: 12, h: 8 },
        targets: [
          { refId: "A", datasourceId: sourceId, query: { sql: "SELECT $gebiet AS ort, 5 AS n" } },
        ],
      },
    ],
  });
  await signInOwner(page);
  await page.goto(`/dashboards/${dashboard}`);
  await expect(
    page.getByRole("article", { name: "Konstante" }).getByText("Nord").first(),
    "control: the panel itself draws",
  ).toBeVisible();
  await page.goto(`/alerting/rules/new?dashboard=${dashboard}&panel=p1`);
  await page.getByRole("button", { name: t("alerting.preview.run") }).click();
  await expect(page.getByText(/^Evaluated at|variable/i).first()).toBeVisible();
  await expect(
    page.getByRole("complementary", { name: t("alerting.preview.title") }).getByRole("table"),
    "the rule made from a working panel has no result: its constant has no value",
  ).toContainText("ort=Nord");
});

test("ALERTS-8 the preview does not show an old result beside a new threshold", async ({
  page,
}) => {
  const made = await rule(owner, sourceId);
  await signInOwner(page);
  await openRule(page, made.id);
  await page.getByRole("button", { name: t("alerting.preview.run") }).click();
  const side = page.getByRole("complementary", { name: t("alerting.preview.title") });
  await expect(side.getByRole("table"), "control: both series fire").toContainText("Firing");
  await expect(side.getByText(t("alerting.preview.outdated"))).toHaveCount(0);
  await threshold(page).fill("1000");
  await expect(side.getByText(t("alerting.preview.outdated"))).toBeVisible();
  await expect(
    side.getByRole("table"),
    "the values keep the condition they were held to",
  ).toContainText("Firing");
  await expect(side).not.toContainText("1,000");
  await page.getByRole("button", { name: t("alerting.preview.run") }).click();
  await expect(side.getByText(t("alerting.preview.outdated"))).toHaveCount(0);
  await expect(side.getByRole("table")).not.toContainText("Firing");
});

test("ALERTS-9 a threshold with a thousands separator is not stored as another number", async ({
  page,
}) => {
  const made = await rule(owner, sourceId);
  await signInOwner(page);
  await openRule(page, made.id);
  await threshold(page).fill("250");
  await saveButton(page).click();
  await expect
    .poll(async () => (await readRule(owner, made.id)).condition.value, { message: "control" })
    .toBe(250);
  // "Saved." stands over the lower edge, where the bar comes back.
  await page.getByRole("button", { name: t("common.dismiss"), exact: true }).click();
  await threshold(page).fill("10,000");
  await saveButton(page).click();
  await expect
    .poll(async () => (await readRule(owner, made.id)).condition.value, {
      message: "'10,000', as the page itself writes ten thousand, is stored as it",
    })
    .toBe(10_000);
});

test("ALERTS-13 a rule from files can be paused where the page says so", async ({ page }) => {
  const set = unique("jagd").replace(/[^A-Za-z0-9._-]/g, "-");
  const input = ruleInput(sourceId);
  const content = JSON.stringify({
    apiVersion: "kalzit/v1",
    kind: "AlertRule",
    uid: `${set}-regel`,
    spec: input,
  });
  const apply = (files: { path: string; content: string }[]) =>
    owner.context.post(`/api/orgs/${owner.orgId}/provisioning/apply`, {
      data: { set, prune: files.length === 0, secretValues: {}, files },
    });
  const applied = await apply([{ path: "rules/regel.json", content }]);
  expect(applied.ok(), await applied.text()).toBe(true);
  const list = await owner.context.get(alerting(owner, "/rules"));
  const { items } = (await list.json()) as { items: { id: string; name: string }[] };
  const id = items.find((item) => item.name === input.name)?.id ?? "";
  await signInOwner(page);
  await openRule(page, id);
  await page.getByRole("button", { name: t("provisioning.badge.managed") }).click();
  await expect(
    page.getByText(t("provisioning.outside.alertRule")),
    "control: the page says that pausing keeps working",
  ).toBeVisible();
  await expect(
    page.getByRole("switch", { name: t("alerting.editor.active") }),
    "the switch to pause it is off limits all the same",
  ).toBeEnabled();
  // Only the files take their rule away again.
  const pruned = await apply([]);
  expect(pruned.ok(), await pruned.text()).toBe(true);
});
