import { Api, unique } from "../support/api";
import { t } from "../support/i18n";
import { expect, signInOwner, test } from "../support/test";
import {
  alerting,
  blip,
  body,
  changeRule,
  PLAIN_QUERY,
  quiet,
  rule,
  silence,
  source,
  untilState,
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
test.beforeEach(({ consoleGuard }) => {
  test.setTimeout(240_000);
  quiet(consoleGuard);
});

const dialogOf = (page: import("@playwright/test").Page) =>
  page.getByRole("dialog", { name: t("alerting.silences.dialogTitle") });
const why = (page: import("@playwright/test").Page) =>
  dialogOf(page).getByRole("textbox", {
    name: new RegExp(`^${t("alerting.silences.q.why")}`),
  });

test("ALERTS-20 a firing instance is silenced from its row", async ({ page }) => {
  const made = await rule(owner, sourceId);
  await untilState(owner, made.id, "firing");
  await signInOwner(page);
  await page.goto("/alerting");
  await page.getByRole("searchbox", { name: t("alerting.rules.search") }).fill(made.name);
  await page
    .getByRole("button", { name: t("alerting.rules.instancesOf", { name: made.name }) })
    .click();
  await page
    .getByRole("list", { name: t("alerting.rules.instancesOf", { name: made.name }) })
    .getByRole("link", { name: /^Silence/ })
    .first()
    .click();
  await expect(dialogOf(page), "control: the dialog opens filled in").toBeVisible();
  await expect(
    dialogOf(page).getByLabel(t("alerting.silences.valueNamed", { index: 1 })),
  ).toHaveValue(made.name);
  await why(page).fill("Wartung");
  await dialogOf(page).getByRole("button", { name: t("alerting.silences.save") }).click();
  await expect(
    dialogOf(page),
    "the dialog that the page itself filled in is refused: its conditions are invalid",
  ).toHaveCount(0);
  const { items } = await body<{ items: { matchers: { value: string }[] }[] }>(
    await owner.context.get(alerting(owner, "/silences")),
    "silences",
  );
  expect(items.some((item) => item.matchers.some((m) => m.value === made.name))).toBe(true);
});

test("ALERTS-21 two silences at once: the rule is silenced until the later end", async ({
  page,
}) => {
  const made = await rule(owner, sourceId);
  await untilState(owner, made.id, "firing");
  const matchers = [{ label: "alertname", op: "=", value: made.name }];
  await silence(owner, matchers, 5 * 3_600_000);
  await signInOwner(page);
  await page.goto("/alerting");
  await page.getByRole("searchbox", { name: t("alerting.rules.search") }).fill(made.name);
  const row = page.getByRole("row").filter({ hasText: made.name });
  const until = row.locator("time").filter({ hasText: /silenced until/ });
  await expect(until, "control: the silence shows").toHaveCount(1);
  const late = await until.getAttribute("datetime");
  await silence(owner, matchers, 3_600_000);
  await page.reload();
  await page.getByRole("searchbox", { name: t("alerting.rules.search") }).fill(made.name);
  await expect(until).toHaveCount(1);
  expect(
    await until.getAttribute("datetime"),
    "the list names the end of the shorter silence although the longer one still holds",
  ).toBe(late);
});

test("ALERTS-22 an opened rule in the list follows a colleague's silence", async ({ page }) => {
  const made = await rule(owner, sourceId);
  await untilState(owner, made.id, "firing");
  await signInOwner(page);
  await page.goto("/alerting");
  await page.getByRole("searchbox", { name: t("alerting.rules.search") }).fill(made.name);
  await page
    .getByRole("button", { name: t("alerting.rules.instancesOf", { name: made.name }) })
    .click();
  const list = page.getByRole("list", {
    name: t("alerting.rules.instancesOf", { name: made.name }),
  });
  await expect(list, "control: the instances fire").toContainText("Firing");
  await changeRule(owner, made.id, { condition: { op: "gt", value: 1000 } });
  await untilState(owner, made.id, "ok");
  const row = page.getByRole("row").filter({ has: page.getByRole("link", { name: made.name }) });
  await expect(row, "control: the row itself refreshes to OK").toContainText("OK", {
    timeout: 60_000,
  });
  await page.waitForTimeout(35_000);
  await expect(
    list,
    "the rule's row says OK, its opened instances still say Firing more than half a minute later",
  ).not.toContainText("Firing", { timeout: 1_000 });
});

test("ALERTS-23 a silence that ended leaves the list of active ones", async ({ page }) => {
  const value = unique("ende").replace(/\W/g, "_");
  await silence(owner, [{ label: "team", op: "=", value }], 15_000);
  await signInOwner(page);
  await page.goto("/alerting/silences");
  const row = page.getByRole("row").filter({ hasText: `team=${value}` });
  await expect(row, "control: it is active").toContainText(t("alerting.silences.status.active"));
  await page.waitForTimeout(80_000);
  expect(
    await row.count(),
    "a minute after its end the silence still stands as active with '1 min left'",
  ).toBe(0);
});

test("ALERTS-24 a failed look-up of the affected instances is not 'affects no instance'", async ({
  page,
}) => {
  const made = await rule(owner, sourceId);
  await untilState(owner, made.id, "firing");
  await signInOwner(page);
  await page.route(/\/alerting\/silences\/preview/, (route) =>
    route.fulfill({
      status: 500,
      json: { error: { code: "internal", message: "internal error" } },
    }),
  );
  const asked = page.waitForResponse(/\/alerting\/silences\/preview/);
  await page.goto(`/alerting/silences?rule=${made.id}`);
  await expect(dialogOf(page)).toBeVisible();
  expect((await asked).status(), "control: the look-up failed").toBe(500);
  await page.waitForTimeout(8_000);
  await expect(
    dialogOf(page).getByText(t("alerting.silences.affectedZero")),
    "the rule fires, the look-up failed, and the dialog says that no instance is affected",
  ).toHaveCount(0);
});

test("ALERTS-25 the history filtered by Firing does not say that it fires until now", async ({
  page,
}) => {
  test.setTimeout(300_000);
  const made = await rule(owner, sourceId);
  await untilState(owner, made.id, "firing");
  await changeRule(owner, made.id, { condition: { op: "gt", value: 1000 } });
  await untilState(owner, made.id, "ok");
  await signInOwner(page);
  await page.goto(`/alerting/rules/${made.id}/history`);
  const strips = page.locator(".alert-timeline .state-strip .visually-hidden");
  const fired = async () => {
    await expect(strips.first()).toBeAttached();
    return (await strips.allTextContents()).map((text) => /Firing from .*? to [^;]*/.exec(text)?.[0]);
  };
  const whole = await fired();
  expect(whole[0], "control: the timeline shows the firing time").toMatch(/^Firing from/);
  // Long enough that "now" reads as another minute than the end of the firing.
  await page.waitForTimeout(65_000);
  await page.reload();
  expect(await fired(), "control: unfiltered, the firing time has its end").toEqual(whole);
  await page.goto(`/alerting/rules/${made.id}/history?state=firing`);
  expect(
    await fired(),
    "with the filter the timeline says the resolved rule fires until now",
  ).toEqual(whole);
});

test("ALERTS-26 Back takes the label filter out of its box too", async ({ page }) => {
  await signInOwner(page);
  await page.goto("/alerting");
  await page.goto("/alerting/history");
  const box = page.getByRole("searchbox", { name: t("alerting.history.labelLabel") });
  await box.fill("team=lager");
  await box.press("Enter");
  await expect(page, "control: the filter is in the address").toHaveURL(/label=/);
  await page.goBack();
  await expect(page).not.toHaveURL(/label=/);
  await page.waitForTimeout(500);
  await expect(box, "the filter is off, the box still shows it").toHaveValue("");
});

test("ALERTS-27 the panel's alert names the instance without an empty part", async ({ page }) => {
  const dashboard = await owner.createDashboard({
    schemaVersion: 1,
    title: unique("Jagd Abzeichen"),
    timeRange: { from: "now-6h", to: "now" },
    variables: [],
    panels: [
      {
        id: "p1",
        type: "table",
        title: "Umsatz",
        grid: { x: 0, y: 0, w: 12, h: 8 },
        targets: [{ refId: "A", datasourceId: sourceId, query: { sql: PLAIN_QUERY } }],
      },
    ],
  });
  const made = await rule(owner, sourceId, { dashboardId: dashboard, panelId: "p1" });
  await untilState(owner, made.id, "firing");
  await signInOwner(page);
  await page.goto(`/dashboards/${dashboard}`);
  await page.getByRole("button", { name: /^Alert/ }).click();
  const dialog = page.getByRole("dialog", {
    name: t("alerting.badge.title", { panel: "Umsatz" }),
  });
  const line = dialog.getByText(/= 7 \(/);
  await expect(line, "control: the firing instances are listed").toBeVisible();
  expect(await line.innerText(), "the name of an instance begins with a stray comma").not.toMatch(
    /(^|· )\s*,/,
  );
});

test("ALERTS-28 a reconnect while an instance is silenced keeps what is typed", async ({
  page,
}) => {
  const made = await rule(owner, sourceId, { query: { query: { sql: PLAIN_QUERY }, steps: [] } });
  const state = await untilState(owner, made.id, "firing");
  const print = state.instances?.[0]?.fingerprint ?? "";
  await signInOwner(page);
  let gone = false;
  await page.route(new RegExp(`/alerting/rules/${made.id}$`), async (route) => {
    const answer = await route.fetch();
    const json = (await answer.json()) as Record<string, unknown>;
    // What the server answers once the instance is gone.
    await route.fulfill({ response: answer, json: gone ? { ...json, instances: [] } : json });
  });
  await page.goto(`/alerting/silences?rule=${made.id}&fingerprint=${print}`);
  await why(page).fill("Umbau am Lager");
  await blip(page);
  await expect(why(page), "control: the connection alone keeps it").toHaveValue("Umbau am Lager");
  gone = true;
  await blip(page);
  await expect(
    why(page),
    "the dialog started over: the reason is gone and its conditions now hold for the whole rule",
  ).toHaveValue("Umbau am Lager");
});

test("ALERTS-29 a link to an instance that is gone does not offer the whole rule", async ({
  page,
}) => {
  const made = await rule(owner, sourceId);
  await untilState(owner, made.id, "firing");
  await signInOwner(page);
  await page.goto(`/alerting/silences?rule=${made.id}&fingerprint=0123456789abcdef`);
  await expect(dialogOf(page), "control: the dialog opens").toBeVisible();
  await expect(
    dialogOf(page).getByText(t("alerting.silences.affectsNowMany", { count: 2 })),
    "asked to silence one instance, the dialog silences all of the rule without saying so",
  ).toHaveCount(0);
});

test("CHECK a silence until a time uses the person's time zone", async ({ pageAs }) => {
  const person = await owner.createMember(unique("Toni Tokio"), "editor");
  const own = await Api.signIn(person.email, person.password);
  await body(
    await own.context.patch("/api/me/preferences", { data: { timeZone: "Asia/Tokyo" } }),
    "time zone",
  );
  await own.dispose();
  const page = await pageAs(person.email, person.password);
  const value = unique("zone").replace(/\W/g, "_");
  await page.goto("/alerting/silences");
  await page.getByRole("button", { name: t("alerting.silences.add"), exact: true }).first().click();
  const dialog = dialogOf(page);
  await dialog.getByLabel(t("alerting.silences.labelNamed", { index: 1 })).fill("team");
  await dialog.getByLabel(t("alerting.silences.valueNamed", { index: 1 })).fill(value);
  await dialog.getByText(t("alerting.silences.duration.until"), { exact: true }).click();
  const day = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10);
  await dialog
    .getByLabel(t("alerting.silences.untilLabel"), { exact: true })
    .fill(`${day}T10:15`);
  await why(page).fill("Zeitzone");
  await dialog.getByRole("button", { name: t("alerting.silences.save") }).dblclick();
  await expect(dialog).toHaveCount(0);
  const { items } = await body<{
    items: { endsAt: number; matchers: { value: string }[] }[];
  }>(await owner.context.get(alerting(owner, "/silences")), "silences");
  const mine = items.filter((item) => item.matchers.some((m) => m.value === value));
  expect(mine, "a double click makes one silence").toHaveLength(1);
  expect(new Date(mine[0]?.endsAt ?? 0).toISOString()).toBe(`${day}T01:15:00.000Z`);
  const row = page.getByRole("row").filter({ hasText: `team=${value}` });
  await expect(row).toContainText("10:15");
});
