import { join } from "node:path";
import type { Page } from "@playwright/test";
import { Api, fixturesDir, unique } from "./support/api";
import { quietNetwork } from "./support/guard-pages";
import { t } from "./support/i18n";
import { PHONE_CONTEXT } from "./support/layout-rules";
import { expectPhoneClean } from "./support/phoneClean";
import { expect, signInOwner, test } from "./support/test";

/**
 * The rebuilt alerting (board Redesign089), behind the alerting switch until the area is done:
 * the tabs in two groups, the rule list with four columns and the rule as a sentence (frame 10,
 * D8), and its states (frame 17); a rule's overview with its history tab and the editor under
 * `/edit` (frame 11, D9, route table 19); the editor with three questions, the chart of the
 * condition and the bar to save (frames 12 and 13, D3, D10 to D12).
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
  await signInOwner(page);
  await page.goto("/alerting");
  await expect(page.getByRole("heading", { name: t("alerting.list.loadFailed") })).toBeVisible();
  await expect(page.getByRole("button", { name: t("common.retry") })).toBeVisible();
});

/**
 * The rule's answer with two instances of long labels, one firing since an hour: the server
 * evaluates on its own clock, so the overview's instances, strips and counts are set here.
 */
async function withInstances(page: Page, ruleId: string): Promise<void> {
  await page.route(new RegExp(`/api/orgs/[^/]+/alerting/rules/${ruleId}$`), async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    const answer = await route.fetch();
    const rule = (await answer.json()) as Record<string, unknown>;
    const now = Date.now();
    const instance = (region: string, state: string, value: number) => ({
      fingerprint: `f-${region}`,
      labels: { region, filiale: `${region}-hauptbahnhof-nord-erdgeschoss-kasse-7` },
      state,
      stateSince: now - 3_600_000,
      pendingSince: null,
      lastEvaluatedAt: now - 10_000,
      lastValue: value,
      lastError: null,
      lastNotifiedAt: null,
      lastNotifiedState: null,
      silencedBy: [],
    });
    await route.fulfill({
      response: answer,
      json: {
        ...rule,
        state: "firing",
        stateSince: now - 3_600_000,
        instanceCounts: { firing: 1, ok: 1 },
        instances: [instance("west", "firing", 485.01), instance("ost", "ok", 280.4)],
      },
    });
  });
}

test("a rule opens to its overview, with its history as a tab and the editor under /edit", async ({
  page,
}) => {
  const sourceName = unique("Alerting Übersicht");
  const sourceId = await optedInSource(sourceName);
  const name = unique("Umsatz je Region über Plan");
  const ruleId = await createRule(name, sourceId, 300);
  await withInstances(page, ruleId);
  await signInOwner(page);
  await page.goto("/alerting");
  await page.getByRole("searchbox", { name: t("alerting.rules.search") }).fill(name);
  await page.getByRole("link", { name }).click();

  await expect(page).toHaveURL(new RegExp(`/alerting/rules/${ruleId}$`));
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  const tabs = page.getByRole("navigation", { name: t("alerting.overview.tabs") });
  await expect(tabs.getByRole("link")).toHaveText([
    t("alerting.overview.tab.overview"),
    t("alerting.overview.tab.history"),
  ]);
  // The rule as two sentences: when it fires, and how it is checked, with the source.
  await expect(page.getByText(sourceName, { exact: false }).first()).toBeVisible();
  const instances = page.getByRole("region", { name: t("alerting.overview.instances") });
  await expect(instances.getByRole("row")).toHaveCount(3);
  await expect(instances.getByText("485.01")).toBeVisible();
  await expect(
    instances.getByText(t("alerting.overview.firingOf", { firing: 1, total: 2 }), {
      exact: false,
    }),
  ).toBeVisible();
  await expect(page.getByRole("region", { name: t("alerting.overview.recent") })).toBeVisible();
  await expect(page.getByRole("region", { name: t("alerting.overview.where") })).toBeVisible();
  await expect(
    page.getByRole("complementary", { name: t("alerting.overview.facts") }),
  ).toContainText(sourceName);

  await tabs.getByRole("link", { name: t("alerting.overview.tab.history") }).click();
  await expect(page).toHaveURL(new RegExp(`/alerting/rules/${ruleId}/history$`));
  await expect(page.getByRole("combobox", { name: t("alerting.history.ruleLabel") })).toHaveCount(
    0,
  );
  // The organization's history on one rule leads to the rule's tab.
  await page.goto(`/alerting/history?rule=${ruleId}`);
  await expect(page).toHaveURL(new RegExp(`/alerting/rules/${ruleId}/history$`));

  await page.goto(`/alerting/rules/${ruleId}`);
  await page.getByRole("link", { name: t("alerting.overview.edit") }).click();
  await expect(page).toHaveURL(new RegExp(`/alerting/rules/${ruleId}/edit$`));
  await expect(page.getByRole("heading", { name: t("alerting.editor.q.when") })).toBeVisible();
});

test("a viewer reads the overview without edit and is led there from the editor's address", async ({
  pageAs,
}) => {
  const sourceId = await optedInSource(unique("Alerting Übersicht Betrachter"));
  const name = unique("Umsatz Übersicht Betrachter");
  const ruleId = await createRule(name, sourceId, 0);
  const viewer = await owner.createMember(unique("Vera Übersicht"), "viewer");
  const page = await pageAs(viewer.email, viewer.password);
  await page.goto(`/alerting/rules/${ruleId}/edit`);
  await expect(page).toHaveURL(new RegExp(`/alerting/rules/${ruleId}$`));
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  await expect(page.getByRole("link", { name: t("alerting.overview.edit") })).toHaveCount(0);
  await expect(page.getByRole("link", { name: t("alerting.rules.silence") })).toHaveCount(0);
});

/**
 * The new screens at a phone's width (phone gate rules of #712): nothing runs past the window,
 * and the layout and glitch rules find nothing on them.
 */

for (const width of [360, 390]) {
  test.describe(`a rule's overview at ${width} px`, () => {
    test.use({
      viewport: { width, height: 800 },
      reducedMotion: "reduce",
      ...(width < 768 ? PHONE_CONTEXT : {}),
    });

    test("fits the phone on both tabs", async ({ page }) => {
      const sourceId = await optedInSource(unique("Alerting Telefon"));
      const ruleId = await createRule(unique("Umsatz je Region über Plan, Telefon"), sourceId, 300);
      await withInstances(page, ruleId);
      await signInOwner(page);
      await page.goto(`/alerting/rules/${ruleId}`);
      await expect(page.getByText("485.01")).toBeVisible();
      await quietNetwork(page);
      await expectPhoneClean(page, width);
      await page.goto(`/alerting/rules/${ruleId}/history`);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      const entries = page.getByRole("table", { name: t("alerting.history.tableCaption") });
      await expect(entries.or(page.getByText(t("alerting.history.none")))).toBeVisible();
      await quietNetwork(page);
      await expectPhoneClean(page, width);
    });

    test("the list in one column, the rule's actions and its evaluation at the lower edge", async ({
      page,
    }) => {
      const sourceId = await optedInSource(unique("Alerting Telefon Liste"));
      const name = unique("Umsatz West, Telefon");
      const ruleId = await createRule(name, sourceId, 300);
      await signInOwner(page);

      // Frame 18: one column, no table; the row opens the overview.
      await page.goto("/alerting");
      await page.getByRole("searchbox", { name: t("alerting.rules.search") }).fill(name);
      const list = page.getByRole("list", { name: t("alerting.tab.rules"), exact: true });
      await expect(list.getByRole("link", { name })).toBeVisible();
      await expect(page.getByRole("table")).toHaveCount(0);
      await quietNetwork(page);
      await expectPhoneClean(page, width);
      await list.getByRole("link", { name }).click();
      await expect(page).toHaveURL(new RegExp(`/alerting/rules/${ruleId}$`));

      // The overview: Stummschalten and Bearbeiten in the bar at the lower edge.
      const bar = page.getByRole("region", { name: t("alerting.overview.actions") });
      await expect(bar.getByRole("link", { name: t("alerting.rules.silence") })).toBeVisible();
      await bar.getByRole("link", { name: t("alerting.overview.edit") }).click();
      await expect(page).toHaveURL(new RegExp(`/alerting/rules/${ruleId}/edit$`));

      // The editor: "Jetzt auswerten" beside Save, the result as a sheet from below (D17).
      const save = page.getByRole("region", { name: t("common.saveBar.label") });
      await save.getByRole("button", { name: t("alerting.preview.run") }).click();
      const sheet = page.getByRole("dialog", { name: t("alerting.preview.title") });
      await expect(sheet).toBeVisible();
      await expect(sheet.getByText(t("alerting.preview.idle"))).toHaveCount(0);
      await quietNetwork(page);
      await expectPhoneClean(page, width);
      await sheet.getByRole("button", { name: t("common.dialog.close") }).click();
      await expect(sheet).toHaveCount(0);
      await expectPhoneClean(page, width);
    });
  });
}

test("the editor asks three questions and saves through the bar at the lower edge", async ({
  page,
}) => {
  const sourceId = await optedInSource(unique("Alerting Editor"));
  const name = unique("Umsatz West, Mittel über Ziel");
  const ruleId = await createRule(name, sourceId, 300);
  await signInOwner(page);
  await page.goto(`/alerting/rules/${ruleId}/edit`);

  for (const question of ["q.when", "q.often", "q.where"] as const) {
    await expect(
      page.getByRole("heading", { name: t(`alerting.editor.${question}`) }),
    ).toBeVisible();
  }
  const when = page.getByRole("region", { name: t("alerting.editor.q.when") });
  await expect(when.getByRole("listitem")).toHaveCount(3);
  await expect(when).toContainText(
    t("alerting.editor.yields", { what: t("alerting.editor.shapeWord.frame") }),
  );
  await expect(page.getByLabel(t("alerting.editor.notifyAfter"))).toBeVisible();
  const bar = page.getByRole("region", { name: t("common.saveBar.label") });
  await expect(bar).toHaveCount(0);

  // The chart of the condition comes with "Jetzt auswerten" (D12).
  await expect(page.getByText(t("alerting.editor.chart.before"))).toBeVisible();
  await page.getByRole("button", { name: t("alerting.preview.run") }).click();
  await expect(page.locator(".rule-chart figcaption")).toContainText(
    t("alerting.editor.chart.caption"),
  );

  const limit = page.getByLabel(t("alerting.editor.threshold"));
  await limit.fill("450");
  await expect(bar).toContainText(
    t("common.saveBar.one", { fields: t("alerting.editor.step.condition") }),
  );
  await expect(page.locator(".rule-editor__sentence")).toContainText(
    t("alerting.sentence.op.gt", { value: "450" }),
  );

  // Leaving asks first; staying keeps the change.
  await page
    .getByRole("navigation", { name: t("shell.breadcrumbs") })
    .getByRole("link", { name })
    .click();
  const leave = page.getByRole("dialog");
  await expect(leave).toBeVisible();
  await leave.getByRole("button", { name: t("common.dialog.cancel") }).click();
  await expect(page).toHaveURL(new RegExp(`/alerting/rules/${ruleId}/edit$`));

  await bar.getByRole("button", { name: t("common.saveBar.save") }).click();
  await expect(bar).toHaveCount(0);
  await page.reload();
  await expect(page.getByLabel(t("alerting.editor.threshold"))).toHaveValue("450");
});

test("a new rule has the bar from the start with “Regel anlegen”", async ({ page }) => {
  await optedInSource(unique("Alerting Neue Regel"));
  await signInOwner(page);
  await page.goto("/alerting/rules/new");
  const bar = page.getByRole("region", { name: t("common.saveBar.label") });
  await expect(bar.getByRole("button", { name: t("alerting.editor.create") })).toBeVisible();
  await expect(page.getByRole("switch", { name: t("alerting.editor.active") })).toHaveCount(0);
});

/**
 * Final UI run FR-3: on a wide screen the bar is as wide as the form's column and rests whole on
 * the window's lower edge, at the top of a long form and halfway down it. It stands after the
 * editor's grid, never inside its form column: from there the bar would hold at the column's
 * own end instead of the window's edge.
 */
async function expectBarOnEdge(page: Page, editor: string, form: string): Promise<void> {
  const bar = page.getByRole("region", { name: t("common.saveBar.label") });
  await expect(bar).toBeVisible();
  const follows = await bar.evaluate((element, selector) => {
    const siblings = [...(element.parentElement?.children ?? [])];
    return (
      element.closest(selector) === null &&
      element.classList.contains("save-bar--form") &&
      siblings.slice(0, siblings.indexOf(element)).some((sibling) => sibling.matches(selector))
    );
  }, editor);
  expect(follows, `the bar follows ${editor} as its sibling`).toBe(true);
  const height = page.viewportSize()?.height ?? 0;
  const main = page.locator(".shell__main");
  for (const share of [0, 0.5]) {
    await main.evaluate((element, at) => {
      element.scrollTop = (element.scrollHeight - element.clientHeight) * at;
    }, share);
    await expect
      .poll(async () => {
        const box = await bar.boundingBox();
        return box === null ? null : Math.round(box.y + box.height);
      })
      .toBe(height);
    const box = await bar.boundingBox();
    expect(box?.y ?? -1).toBeGreaterThan(0);
  }
  // The form is longer than the window, so the halfway step above scrolled the page.
  expect(await main.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  const column = await page.locator(form).first().boundingBox();
  const box = await bar.boundingBox();
  expect(Math.abs((box?.width ?? 0) - (column?.width ?? -10))).toBeLessThanOrEqual(1);
  expect(Math.abs((box?.x ?? 0) - (column?.x ?? -10))).toBeLessThanOrEqual(1);
}

for (const [width, height] of [
  [1280, 720],
  [2560, 1440],
] as const) {
  test.describe(`the rule editor's bar at ${width} px`, () => {
    test.use({ viewport: { width, height }, reducedMotion: "reduce" });

    test("rests whole on the window's edge, as wide as its form", async ({ page }) => {
      await optedInSource(unique("Alerting Breit"));
      await signInOwner(page);
      await page.goto("/alerting/rules/new");
      await expectBarOnEdge(page, ".rule-editor", ".rule-editor__form");
    });
  });
}

// The other three editors with the bar: a low window, so that each form is longer than it.
for (const width of [1280, 2560]) {
  test.describe(`the editors' bars at ${width} px`, () => {
    test.use({ viewport: { width, height: 480 }, reducedMotion: "reduce" });

    for (const [name, path, editor, form] of [
      ["policy", "/alerting/policies/new", ".policy-editor", ".alert-editor__form"],
      ["report", "/reports/new", ".report-editor", ".report-editor__form"],
      ["contact point", "/alerting/contact-points/new", ".contact-editor", ".contact-editor"],
    ] as const) {
      test(`${name}: the bar on the window's edge, as wide as its form`, async ({ page }) => {
        await signInOwner(page);
        await page.goto(path);
        await expectBarOnEdge(page, editor, form);
      });
    }
  });
}

for (const width of [360, 390]) {
  test.describe(`the rule editor at ${width} px`, () => {
    test.use({
      viewport: { width, height: 800 },
      reducedMotion: "reduce",
      ...(width < 768 ? PHONE_CONTEXT : {}),
    });

    test("fits the phone, with and without the bar to save", async ({ page }) => {
      const sourceId = await optedInSource(unique("Alerting Editor Telefon"));
      const ruleId = await createRule(
        unique("Umsatz West, Mittel über Ziel, Telefon"),
        sourceId,
        300,
      );
      await signInOwner(page);
      await page.goto(`/alerting/rules/${ruleId}/edit`);
      await expect(page.getByRole("heading", { name: t("alerting.editor.q.when") })).toBeVisible();
      await quietNetwork(page);
      await expectPhoneClean(page, width);
      await page.getByLabel(t("alerting.editor.threshold")).fill("450");
      await expect(page.getByRole("region", { name: t("common.saveBar.label") })).toBeVisible();
      await expectPhoneClean(page, width);
    });
  });
}

/** A silence through the API, active for two hours from now. */
async function createSilence(comment: string, value: string): Promise<string> {
  const answer = await owner.context.post(`/api/orgs/${owner.orgId}/alerting/silences`, {
    data: {
      matchers: [{ label: "team", op: "=", value }],
      endsAt: Date.now() + 2 * 3_600_000 + 10 * 60_000,
      comment,
    },
  });
  expect(answer.status()).toBe(201);
  return ((await answer.json()) as { id: string }).id;
}

test("the silences say what, why and how long, and the dialog asks three questions", async ({
  page,
}) => {
  const comment = unique("Wartung am Lagerserver");
  const value = unique("lager").replaceAll(" ", "-");
  await createSilence(comment, value);
  await signInOwner(page);
  await page.goto("/alerting/silences");

  await expect(page.getByText(t("alerting.silences.leadRedesign"))).toBeVisible();
  const table = page.getByRole("table");
  await expect(table.getByRole("columnheader")).toHaveText([
    t("alerting.silences.column.status"),
    t("alerting.silences.column.what"),
    t("alerting.silences.column.window"),
    t("alerting.silences.column.affects"),
    t("alerting.silences.column.by"),
    t("alerting.rules.column.actions"),
  ]);
  const row = page.getByRole("row").filter({ hasText: comment });
  await expect(row).toContainText(`team=${value}`);
  await expect(row).toContainText(/\d+ h \d+ min left|\d+ h left/);

  // The dialog: what, how long, why; one close in the title, one action in the footer (D15).
  await page
    .getByRole("button", { name: t("alerting.silences.add") })
    .first()
    .click();
  const dialog = page.getByRole("dialog", { name: t("alerting.silences.dialogTitle") });
  await expect(dialog.getByRole("group", { name: t("alerting.silences.q.what") })).toBeVisible();
  await expect(dialog.getByRole("group", { name: t("alerting.silences.q.howLong") })).toBeVisible();
  await expect(dialog.locator(".dialog__footer").getByRole("button")).toHaveText([
    t("alerting.silences.save"),
  ]);
  await dialog.getByLabel(t("alerting.silences.labelNamed", { index: 1 })).fill("team");
  const newValue = unique("umzug").replaceAll(" ", "-");
  await dialog.getByLabel(t("alerting.silences.valueNamed", { index: 1 })).fill(newValue);
  await dialog.getByRole("button", { name: t("alerting.silences.save") }).click();
  await expect(dialog.getByText(t("alerting.reason.alerts.comment_required"))).toBeVisible();
  const newComment = unique("Umzug Lager Nord");
  await dialog
    .getByRole("textbox", { name: new RegExp(`^${t("alerting.silences.q.why")}`) })
    .fill(newComment);
  await dialog.getByRole("button", { name: t("alerting.silences.save") }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("row").filter({ hasText: newComment })).toContainText(
    `team=${newValue}`,
  );
});

test("a viewer reads the silences with a note and no actions", async ({ pageAs }) => {
  const comment = unique("Wartung Betrachter");
  await createSilence(comment, "betrachter");
  const viewer = await owner.createMember(unique("Vera Stumm"), "viewer");
  const page = await pageAs(viewer.email, viewer.password);
  await page.goto("/alerting/silences");
  await expect(page.getByText(t("alerting.silences.readOnly"))).toBeVisible();
  await expect(page.getByRole("row").filter({ hasText: comment })).toBeVisible();
  await expect(page.getByRole("button", { name: t("alerting.silences.add") })).toHaveCount(0);
  await expect(page.getByRole("button", { name: t("alerting.silences.end") })).toHaveCount(0);
});

for (const width of [360, 390, 1280]) {
  test.describe(`the silences at ${width} px`, () => {
    test.use({
      viewport: { width, height: 800 },
      reducedMotion: "reduce",
      ...(width < 768 ? PHONE_CONTEXT : {}),
    });

    test("fit the window, the list and the open dialog", async ({ page }) => {
      await createSilence(unique("Wartung am Lagerserver, Ticket BETR-212"), "lager-telefon");
      await signInOwner(page);
      await page.goto("/alerting/silences");
      await expect(page.getByRole("table")).toBeVisible();
      await quietNetwork(page);
      await expectPhoneClean(page, width);
      await page
        .getByRole("button", { name: t("alerting.silences.add") })
        .first()
        .click();
      const dialog = page.getByRole("dialog", { name: t("alerting.silences.dialogTitle") });
      await expect(dialog).toBeVisible();
      if (width < 768) {
        // On a phone the dialog fills the screen (frame 18).
        const box = await dialog.boundingBox();
        expect(box?.width).toBe(width);
      }
      await expectPhoneClean(page, width);
    });
  });
}

/** A webhook contact point through the API (the e2e server has no mail server). */
async function createContactPoint(name: string): Promise<string> {
  const answer = await owner.context.post(`/api/orgs/${owner.orgId}/alerting/contact-points`, {
    data: { name, kind: "webhook", language: "de", url: "http://127.0.0.1:9/kalzit" },
  });
  expect(answer.status()).toBe(201);
  return ((await answer.json()) as { id: string }).id;
}

test("a contact point opens on its own page, is tested before saving and saved through the bar", async ({
  page,
}) => {
  const name = unique("Lager-Webhook");
  await signInOwner(page);
  await page.goto("/alerting/contact-points");
  await page
    .getByRole("link", { name: t("alerting.contact.newTitle") })
    .first()
    .click();
  await expect(page).toHaveURL(/\/alerting\/contact-points\/new/);
  const bar = page.getByRole("region", { name: t("common.saveBar.label") });
  await expect(bar).toBeVisible();
  await page.getByRole("radio", { name: t("alerting.contact.kind.webhook") }).click();
  await page.getByLabel(t("alerting.editor.name")).fill(name);
  await page.getByLabel(t("alerting.contact.url")).fill("https://127.0.0.1:9/kalzit");
  // The test goes to the form as it stands; nothing is stored by it (D14).
  await page.getByRole("button", { name: t("alerting.contactPage.runTest"), exact: true }).click();
  await expect(page.getByText(t("alerting.contactPage.notSaved"), { exact: false })).toBeVisible();
  await expect(page.getByRole("button", { name: t("alerting.contactPage.again") })).toBeVisible();
  await bar.getByRole("button", { name: t("common.saveBar.save") }).click();
  const secret = page.getByRole("dialog", { name: t("alerting.contact.secretTitle", { name }) });
  await expect(secret).toBeVisible();
  await secret.getByRole("button", { name: t("alerting.contact.secretDone") }).click();
  await expect(page).toHaveURL(/\/alerting\/contact-points\/[^/]+$/);
  await expect(page.getByText(t("alerting.contactPage.kindFixed"))).toBeVisible();
  await expect(bar).toHaveCount(0);
  // The save bar that opened the dialog is gone: the focus stays in the page's content (GT-15).
  await expect
    .poll(() => page.evaluate(() => document.activeElement?.closest("main") !== null))
    .toBe(true);

  // A change shows in the bar; leaving with it asks first.
  await page.getByLabel(t("alerting.editor.name")).fill(`${name} Nord`);
  await expect(bar).toContainText(t("alerting.editor.name"));
  await page
    .getByRole("navigation", { name: t("shell.breadcrumbs") })
    .getByRole("link", { name: t("alerting.tab.contactPoints") })
    .click();
  const ask = page.getByRole("dialog", { name: t("dashboards.leave.title") });
  await expect(ask).toBeVisible();
  await ask.getByRole("button", { name: t("common.dialog.cancel") }).click();
  await bar.getByRole("button", { name: t("common.saveBar.save") }).click();
  await expect(bar).toHaveCount(0);
  await page.goto("/alerting/contact-points");
  const row = page.getByRole("row").filter({ hasText: `${name} Nord` });
  await expect(row).toContainText(t("alerting.contact.kind.webhook"));
  await expect(row).toContainText(t("alerting.contact.never"));
  await expect(
    row.getByRole("button", {
      name: t("alerting.contactPage.runTestNamed", { name: `${name} Nord` }),
    }),
  ).toBeVisible();
});

test("an editor reads a contact point on its page without the bar", async ({ pageAs }) => {
  const name = unique("Bereitschaft Lager");
  const id = await createContactPoint(name);
  const editor = await owner.createMember(unique("Eda Kontakt"), "editor");
  const page = await pageAs(editor.email, editor.password);
  await page.goto("/alerting/contact-points");
  await expect(page.getByText(t("alerting.contactPage.readOnly"))).toBeVisible();
  await expect(page.getByRole("link", { name: t("alerting.contact.newTitle") })).toHaveCount(0);
  await page.getByRole("link", { name }).click();
  await expect(page).toHaveURL(new RegExp(`/alerting/contact-points/${id}$`));
  await expect(page.getByText(t("alerting.contactPage.readOnly"))).toBeVisible();
  await expect(page.getByLabel(t("alerting.editor.name"))).toHaveCount(0);
  await expect(page.getByRole("region", { name: t("common.saveBar.label") })).toHaveCount(0);
});

for (const width of [360, 390, 1280]) {
  test.describe(`the contact points at ${width} px`, () => {
    test.use({
      viewport: { width, height: 800 },
      reducedMotion: "reduce",
      ...(width < 768 ? PHONE_CONTEXT : {}),
    });

    test("fit the window, the list and a contact point's page with its bar", async ({ page }) => {
      const name = unique("Bereitschaft Telefon");
      const id = await createContactPoint(name);
      await signInOwner(page);
      await page.goto("/alerting/contact-points");
      await expect(page.getByRole("table")).toBeVisible();
      await quietNetwork(page);
      await expectPhoneClean(page, width);
      await page.goto(`/alerting/contact-points/${id}`);
      await expect(page.getByLabel(t("alerting.editor.name"))).toBeVisible();
      await quietNetwork(page);
      await expectPhoneClean(page, width);
      await page.getByLabel(t("alerting.editor.name")).fill(`${name} Nord`);
      await expect(page.getByRole("region", { name: t("common.saveBar.label") })).toBeVisible();
      await expectPhoneClean(page, width);
    });
  });
}

/** A policy below the root through the API, matching one team. */
async function createPolicy(name: string, team: string): Promise<string> {
  const tree = (await (
    await owner.context.get(`/api/orgs/${owner.orgId}/alerting/policies`)
  ).json()) as { items: { id: string; isRoot: boolean }[] };
  const answer = await owner.context.post(`/api/orgs/${owner.orgId}/alerting/policies`, {
    data: {
      parentId: tree.items.find((item) => item.isRoot)?.id ?? "",
      name,
      matchers: [{ label: "team", op: "=", value: team }],
    },
  });
  expect(answer.status()).toBe(201);
  return ((await answer.json()) as { id: string }).id;
}

test("the policies stand as a tree with the route check beside it", async ({ page }) => {
  const name = unique("Lager");
  const team = unique("lager").replaceAll(" ", "-");
  await createPolicy(name, team);
  await signInOwner(page);
  await page.goto("/alerting/policies");
  const tree = page.getByRole("tree", { name: t("alerting.policies.treeLabel") });
  const row = tree.getByRole("treeitem", { name });
  await expect(row).toContainText(`team = ${team}`);
  const check = page.getByRole("region", { name: t("alerting.policyTree.check") });
  await check
    .getByRole("textbox", { name: t("alerting.policies.check.labels") })
    .fill(`team=${team}`);
  await expect(check.getByText(t("alerting.policyTree.endsHere"), { exact: false })).toBeVisible();
  await expect(row).toHaveAttribute("data-way", "end");
  await expect(row.getByText(t("alerting.policyTree.end"), { exact: true })).toBeVisible();

  // A policy opens on its page with the bar to save; leaving with a change asks first.
  await row.getByRole("link", { name }).click();
  await expect(page).toHaveURL(/\/alerting\/policies\/[^/]+$/);
  const bar = page.getByRole("region", { name: t("common.saveBar.label") });
  await expect(bar).toHaveCount(0);
  await page
    .getByRole("textbox", { name: t("alerting.editor.name"), exact: true })
    .fill(`${name} Nord`);
  await expect(bar).toContainText(t("alerting.editor.name"));
  await bar.getByRole("button", { name: t("common.saveBar.save") }).click();
  await expect(bar).toHaveCount(0);
});

test("a rule's way leads to the route check with the rule filled in", async ({ page }) => {
  const sourceId = await optedInSource(unique("Alerting Weg"));
  const ruleName = unique("Umsatz Weg");
  const ruleId = await createRule(ruleName, sourceId, 0);
  await signInOwner(page);
  await page.goto(`/alerting/rules/${ruleId}`);
  await page.getByRole("link", { name: t("alerting.overview.checkWay") }).click();
  await expect(page).toHaveURL(new RegExp(`/alerting/policies\\?check=${ruleId}$`));
  const check = page.getByRole("region", { name: t("alerting.policyTree.check") });
  await expect(
    check.getByRole("combobox", { name: t("alerting.policyTree.ruleOrLabels") }),
  ).toContainText(ruleName);
  await expect(check.getByText(t("alerting.policyTree.endsHere"), { exact: false })).toBeVisible();
});

for (const width of [360, 390, 1280]) {
  test.describe(`the policies at ${width} px`, () => {
    test.use({
      viewport: { width, height: 800 },
      reducedMotion: "reduce",
      ...(width < 768 ? PHONE_CONTEXT : {}),
    });

    test("fit the window, the tree with its check and a policy's page", async ({ page }) => {
      const name = unique("Telefon");
      const team = unique("telefon").replaceAll(" ", "-");
      const id = await createPolicy(name, team);
      await signInOwner(page);
      await page.goto("/alerting/policies");
      await expect(page.getByRole("tree")).toBeVisible();
      await page
        .getByRole("region", { name: t("alerting.policyTree.check") })
        .getByRole("textbox", { name: t("alerting.policies.check.labels") })
        .fill(`team=${team}`);
      await expect(
        page.getByText(t("alerting.policyTree.endsHere"), { exact: false }),
      ).toBeVisible();
      await quietNetwork(page);
      await expectPhoneClean(page, width);
      await page.goto(`/alerting/policies/${id}`);
      await page
        .getByRole("textbox", { name: t("alerting.editor.name"), exact: true })
        .fill(`${name} Nord`);
      await expect(page.getByRole("region", { name: t("common.saveBar.label") })).toBeVisible();
      await expectPhoneClean(page, width);
    });
  });
}
