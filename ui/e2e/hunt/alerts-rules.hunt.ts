import { Api, unique } from "../support/api";
import { t } from "../support/i18n";
import { expectSelectValue, selectOption } from "../support/select";
import { expect, signInOwner, test } from "../support/test";
import { fillQuery } from "../support/ui";
import {
  alerting,
  bar,
  blip,
  body,
  changeRule,
  clearToasts,
  nameField,
  openRule,
  optIn,
  quiet,
  readRule,
  rule,
  ruleInput,
  saveButton,
  source,
  threshold,
} from "./alerts-kit";

test.use({ sentinels: false });

let owner: Api;
let sourceId: string;
test.beforeAll(async () => {
  owner = await Api.owner();
  sourceId = await source(owner);
});
test.afterAll(async () => {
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
  await blip(page);
  await expect(threshold(page), "control: the connection alone keeps the change").toHaveValue(
    "4321",
  );
  await changeRule(owner, made.id, { description: "von jemand anderem" });
  await blip(page);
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
  await blip(page);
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
  const before = await page.locator("main").innerText();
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
  await page.waitForTimeout(2_000);
  expect(
    await page.locator("main").innerText(),
    "the page reads exactly as before the failed save: nothing says it failed",
  ).not.toBe(before);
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
  await page.waitForTimeout(2_000);
  await expect(description, "the text typed during the save is gone").toHaveValue(
    "getippt beim Speichern",
  );
});

test("ALERTS-5 a late preview of the old source leaves the new source's result kind", async ({
  page,
}) => {
  const mongo = await owner.createSource(
    unique("Jagd Mongo"),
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
    unique("Jagd Mongo"),
    "mongodb",
    { hosts: "127.0.0.1:9", database: "shop" },
    {},
  );
  await optIn(owner, mongo);
  const dashboard = await owner.createDashboard({
    schemaVersion: 1,
    title: unique("Jagd Dokumente"),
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
    page.getByText(
      t("alerting.editor.yields", { what: t("alerting.editor.shapeWord.documents") }),
    ),
    "a rule made from a document panel starts as one for tables",
  ).toBeVisible();
});

test("ALERTS-7 a rule from a panel with a constant variable can be evaluated", async ({ page }) => {
  const dashboard = await owner.createDashboard({
    schemaVersion: 1,
    title: unique("Jagd Konstante"),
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
  await threshold(page).fill("1000");
  await expect(side, "control: the preview follows the threshold").toContainText("1,000");
  const text = await side.innerText();
  expect(
    /1,000/.test(text) && /Firing/.test(text) && !/changed|outdated|again/i.test(text),
    "the preview says '> 1,000' and 'Firing' for the values 5 and 7, without a word that it is old",
  ).toBe(false);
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
  await clearToasts(page);
  await threshold(page).fill("10,000");
  await saveButton(page).click();
  await page.waitForTimeout(3_000);
  expect(
    [250, 10_000],
    "'10,000', as the page itself writes ten thousand, is stored as 10",
  ).toContain((await readRule(owner, made.id)).condition.value);
});

test("ALERTS-10 a change left behind after a save without connection is not saved later", async ({
  page,
}) => {
  const made = await rule(owner, sourceId, { description: "unverändert" });
  await signInOwner(page);
  await page.goto("/alerting");
  await openRule(page, made.id);
  await threshold(page).fill("77");
  await page.context().setOffline(true);
  await saveButton(page).click();
  await page.waitForTimeout(4_000);
  const main = await page.locator("main").innerText();
  await page
    .getByRole("navigation", { name: t("shell.breadcrumbs") })
    .getByRole("link", { name: made.name })
    .click();
  const ask = page.getByRole("dialog", { name: t("dashboards.leave.title") });
  await expect(ask, "control: leaving asks").toBeVisible();
  await ask.getByRole("button", { name: t("dashboards.leave.confirm") }).click();
  await expect(ask).toHaveCount(0);
  await page.context().setOffline(false);
  await page.waitForTimeout(5_000);
  expect(
    (await readRule(owner, made.id)).condition.value,
    "the change the person gave up on leaving was saved once the connection was back",
  ).toBe(1);
  expect(main.length).toBeGreaterThan(0);
});

test("ALERTS-11 saving without connection says so", async ({ page }) => {
  const made = await rule(owner, sourceId);
  await signInOwner(page);
  await openRule(page, made.id);
  await threshold(page).fill("77");
  await page.context().setOffline(true);
  await saveButton(page).click();
  await expect(
    page.getByText(/connection|offline|reach|network/i).first(),
    "the button turns without end and nothing says that there is no connection",
  ).toBeVisible({ timeout: 15_000 });
});

test("CHECK a double click on Create makes one rule", async ({ page }) => {
  const name = unique("Jagd Doppelklick");
  await signInOwner(page);
  await page.goto("/alerting/rules/new");
  await nameField(page).fill(name);
  await selectOption(page.getByLabel(t("alerting.editor.source"), { exact: true }), {
    value: sourceId,
  });
  await fillQuery(page, "SELECT 5 AS amount");
  await page.keyboard.press("Escape");
  await threshold(page).fill("3");
  await bar(page)
    .getByRole("button", { name: t("alerting.editor.create") })
    .dblclick();
  await expect(page).toHaveURL(/\/alerting\/rules\/[^/]+$/);
  const { items } = await body<{ items: { name: string }[] }>(
    await owner.context.get(alerting(owner, "/rules")),
    "rules",
  );
  expect(items.filter((item) => item.name === name)).toHaveLength(1);
});

test("CHECK an ended session while editing leads to sign in with a reason", async ({ page }) => {
  const made = await rule(owner, sourceId);
  await signInOwner(page);
  await openRule(page, made.id);
  await threshold(page).fill("77");
  await page.context().clearCookies();
  await saveButton(page).click();
  await page.waitForTimeout(4_000);
  const ask = page.getByRole("dialog", { name: t("dashboards.leave.title") });
  expect(await ask.count(), "a question to leave stands over the ended session").toBe(0);
  await expect(page).toHaveURL(/sign-in|login/);
  expect((await readRule(owner, made.id)).condition.value).toBe(1);
});

test("ALERTS-12 Save stays free after a save", async ({ page }) => {
  const made = await rule(owner, sourceId);
  await signInOwner(page);
  await openRule(page, made.id);
  await threshold(page).fill("250");
  await saveButton(page).click();
  await expect
    .poll(async () => (await readRule(owner, made.id)).condition.value, { message: "control" })
    .toBe(250);
  // The pointer rests where the person clicked; the next change is typed.
  await threshold(page).fill("260");
  await expect(saveButton(page), "control: there is something to save").toBeVisible();
  // Longer than a confirmation stays.
  await page.waitForTimeout(9_000);
  const covered = await saveButton(page).evaluate((button) => {
    const box = button.getBoundingClientRect();
    const top = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
    return top?.closest(".toast") !== null;
  });
  expect(covered, "nine seconds after the save its confirmation still lies on Save").toBe(false);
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
  const applied = await owner.context.post(`/api/orgs/${owner.orgId}/provisioning/apply`, {
    data: {
      set,
      prune: false,
      secretValues: {},
      files: [{ path: "rules/regel.json", content }],
    },
  });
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
});

for (const wait of [0, 1_500]) {
  test(`ALERTS-14 Back after leaving a changed rule opens its editor again, after ${wait} ms`, async ({
    page,
  }) => {
    const made = await rule(owner, sourceId);
    await signInOwner(page);
    await openRule(page, made.id);
    for (let round = 0; round < 4; round += 1) {
      await threshold(page).fill(String(100 + round));
      await page
        .getByRole("navigation", { name: t("shell.breadcrumbs") })
        .getByRole("link", { name: made.name, exact: true })
        .click();
      await page
        .getByRole("dialog", { name: t("dashboards.leave.title") })
        .getByRole("button", { name: t("dashboards.leave.confirm") })
        .click();
      await expect(page, "control: the overview is open").toHaveURL(new RegExp(`${made.id}$`));
      await page.waitForTimeout(wait);
      await page.goBack();
      await page.waitForTimeout(3_000);
      expect(new URL(page.url()).pathname, `round ${round}: the address after Back`).toBe(
        `/alerting/rules/${made.id}/edit`,
      );
      await expect(threshold(page), `round ${round}: the editor stands after Back`).toBeVisible();
    }
  });
}
