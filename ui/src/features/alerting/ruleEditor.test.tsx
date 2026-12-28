import { screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { translate } from "../../i18n/i18n";
import { failWhile } from "../../test/failWhile";
import { installFakeServer, TEST_USER } from "../../test/fakeServer";
import { stubPhone } from "../../test/matchMedia";
import { renderApp } from "../../test/renderApp";
import { emptyModel, type PanelModel } from "../dashboards/model";
import { addDashboard } from "../dashboards/test/fakeDashboards";
import { PG_ID } from "../datasources/test/fakeDatasources";
import { changedRuleParts, chartScale, conditionHolds } from "./ruleEditorModel";
import { draftFromRule } from "./ruleModel";
import { FAKE_STATUS_ON, FAKE_STATUS_ROUTING } from "./test/fakeAlerting";

const t = (key: Parameters<typeof translate>[1], params?: Record<string, string | number>) =>
  translate("en", key, params ?? {});

const RULE = {
  id: "r1",
  name: "Umsatz West, Mittel über Ziel",
  description: "",
  runbookUrl: null,
  datasourceId: PG_ID,
  query: { query: { sql: "SELECT ts AS time, amount FROM sales" }, steps: [], variables: {} },
  queryHidden: false,
  dataHidden: false,
  rangeSecs: 600,
  reduce: { shape: "frame", function: "mean" },
  condition: { op: "gt", value: 400 },
  intervalSecs: 30,
  forSecs: 300,
  noDataState: "no_data",
  errorState: "error",
  labels: { team: "vertrieb" },
  reminderSecs: 14_400,
  paused: false,
  routing: "direct",
  contactPointIds: ["cp1"],
  dashboardId: null,
  panelId: null,
  version: 1,
  createdBy: "u1",
  createdAt: 0,
  updatedBy: "u1",
  updatedByName: "Mira Okafor",
  updatedAt: 0,
  lastEvaluatedAt: null,
  lastDurationMs: null,
  lastError: null,
  skippedEvaluations: 0,
  state: null,
  instanceCounts: {},
};

const PANEL: PanelModel = {
  id: "p1",
  type: "stat",
  title: "Revenue today",
  grid: { x: 0, y: 0, w: 12, h: 8 },
  targets: [{ refId: "A", datasourceId: PG_ID, query: { sql: "SELECT 1 AS v" } }],
  transformations: [],
  options: {},
  fieldConfig: {},
};

const PREVIEW = {
  evaluatedAt: Date.now(),
  datasourceOptedIn: true,
  shape: "frame",
  queryError: null,
  error: null,
  truncated: null,
  series: [
    { labels: { region: "west" }, field: "amount", value: 435.73, conditionMet: true },
    { labels: { region: "ost" }, field: "amount", value: 280.4, conditionMet: false },
  ],
  valueFields: ["amount"],
  labelFields: ["region"],
  skippedDocuments: 0,
  graph: null,
  steps: [],
  measureStep: null,
  instances: [
    { labels: { region: "west" }, state: "pending", pendingTarget: "firing", value: 435.73 },
    { labels: { region: "ost" }, state: "ok", pendingTarget: null, value: 280.4 },
  ],
  message: null,
};

function open(
  path: string,
  role: string,
  setup?: (server: ReturnType<typeof installFakeServer>) => void,
) {
  const server = installFakeServer({
    signedIn: true,
    user: { ...TEST_USER, isServerAdmin: false, orgs: [{ id: "o1", name: "MouseWerk", role }] },
  });
  server.areas.alerting.status = { ...FAKE_STATUS_ON };
  server.areas.alerting.rules = [RULE as unknown as Record<string, unknown>];
  server.areas.alerting.sources = [{ datasourceId: PG_ID, name: "Sales DB", kind: "postgres" }];
  server.areas.alerting.contactPoints = [
    { id: "cp1", name: "Vertrieb Bereitschaft", kind: "mail", language: "de", details: false },
  ];
  setup?.(server);
  return { server, ...renderApp(path) };
}

/** The rule as a sentence on top of the editor. */
const sentence = () => document.querySelector(".rule-editor__sentence")?.textContent ?? "";

afterEach(() => window.localStorage.clear());

describe("the parts of the rebuilt editor (board Redesign089, frames 12 and 13)", () => {
  it("names the parts that differ from the saved rule, in the form's order", () => {
    const saved = draftFromRule(RULE as never);
    expect(changedRuleParts(saved, saved)).toEqual([]);
    expect(
      changedRuleParts(saved, { ...saved, value: "450", name: ` ${saved.name} `, forSecs: 60 }),
    ).toEqual(["condition", "for"]);
    // An empty label row that was only added is no change yet.
    expect(
      changedRuleParts(saved, { ...saved, labels: [...saved.labels, { key: "", value: "" }] }),
    ).toEqual([]);
    expect(changedRuleParts(saved, { ...saved, frameFunction: "max" })).toEqual(["reduce"]);
  });

  it("compares as the server does, and scales values and limits together", () => {
    expect(conditionHolds({ op: "gt", value: 400 }, 435.73)).toBe(true);
    expect(conditionHolds({ op: "lte", value: 400 }, 400)).toBe(true);
    expect(conditionHolds({ op: "ne", value: 1 }, 1)).toBe(false);
    expect(conditionHolds({ op: "outside", low: 150, high: 200 }, 210)).toBe(true);
    expect(conditionHolds({ op: "inside", low: 150, high: 200 }, 210)).toBe(false);
    const x = chartScale([100, 300], [400]);
    expect(x(0)).toBe(0);
    expect(x(400)).toBeLessThan(100);
    expect(x(400)).toBeGreaterThan(x(300));
  });
});

describe("the rebuilt rule editor with the alerting switch on", () => {
  it("asks three questions, numbers only the rule's steps and names functions in words", async () => {
    open("/alerting/rules/r1/edit", "editor");
    expect(await screen.findByRole("heading", { name: t("alerting.editor.q.when") })).toBeTruthy();
    expect(screen.getByRole("heading", { name: t("alerting.editor.q.often") })).toBeTruthy();
    expect(screen.getByRole("heading", { name: t("alerting.editor.q.where") })).toBeTruthy();
    // The rule as a sentence on top.
    expect(sentence()).toMatch(/the mean per series.*greater than 400.*5 minutes/);
    const when = screen.getByRole("region", { name: t("alerting.editor.q.when") });
    expect(
      within(when)
        .getAllByRole("listitem")
        .map((item) => item.getAttribute("aria-labelledby")),
    ).toHaveLength(3);
    // The shape is read, not chosen (D11).
    expect(
      within(when).getByText(
        t("alerting.editor.yields", { what: t("alerting.editor.shapeWord.frame") }),
        { exact: false },
      ),
    ).toBeTruthy();
    expect(screen.queryByRole("radiogroup", { name: t("alerting.editor.shape") })).toBeNull();
    const fn = screen.getByLabelText(t("alerting.editor.fromEach"));
    expect(fn.textContent ?? (fn as HTMLSelectElement).value).toBeTruthy();
    expect(screen.getByText(t("alerting.editor.notifyAfter"))).toBeTruthy();
    // Nothing changed yet: no bar to save, the header holds only "Active".
    expect(screen.queryByRole("region", { name: t("common.saveBar.label") })).toBeNull();
    expect(screen.getByRole("switch", { name: t("alerting.editor.active") })).toBeTruthy();
  });

  it("names a change in the bar at the lower edge, saves it and can discard it", async () => {
    const { user, server } = open("/alerting/rules/r1/edit", "editor");
    const limit = await screen.findByLabelText(t("alerting.editor.threshold"));
    await user.clear(limit);
    await user.type(limit, "450");
    const bar = screen.getByRole("region", { name: t("common.saveBar.label") });
    expect(
      within(bar).getByText(
        t("common.saveBar.one", { fields: t("alerting.editor.step.condition") }),
      ),
    ).toBeTruthy();
    // The sentence follows the field.
    expect(sentence()).toMatch(/greater than 450/);
    await user.click(within(bar).getByRole("button", { name: t("common.saveBar.discard") }));
    expect(screen.queryByRole("region", { name: t("common.saveBar.label") })).toBeNull();
    expect((screen.getByLabelText(t("alerting.editor.threshold")) as HTMLInputElement).value).toBe(
      "400",
    );

    await user.clear(screen.getByLabelText(t("alerting.editor.threshold")));
    await user.type(screen.getByLabelText(t("alerting.editor.threshold")), "450");
    await user.click(
      within(screen.getByRole("region", { name: t("common.saveBar.label") })).getByRole("button", {
        name: t("common.saveBar.save"),
      }),
    );
    await waitFor(() =>
      expect(server.areas.alerting.saved.at(-1)?.condition).toEqual({ op: "gt", value: 450 }),
    );
    await waitFor(() =>
      expect(screen.queryByRole("region", { name: t("common.saveBar.label") })).toBeNull(),
    );
  });

  it("asks for the rule's way through the policies once, not again after saving", async () => {
    const { user, server } = open("/alerting/rules/r1/edit", "editor", (s) => {
      s.areas.alerting.status = { ...FAKE_STATUS_ROUTING };
    });
    const asked = () =>
      server.areas.alerting.policyRequests.filter(({ route }) => route.endsWith("/route")).length;
    const limit = await screen.findByLabelText(t("alerting.editor.threshold"));
    await waitFor(() => expect(asked()).toBe(1));
    await user.clear(limit);
    await user.type(limit, "450");
    const bar = screen.getByRole("region", { name: t("common.saveBar.label") });
    await user.click(within(bar).getByRole("button", { name: t("common.saveBar.save") }));
    await waitFor(() =>
      expect(screen.queryByRole("region", { name: t("common.saveBar.label") })).toBeNull(),
    );
    expect(server.areas.alerting.saved).toHaveLength(1);
    expect(asked()).toBe(1);
  });

  it("asks before leaving with unsaved changes", async () => {
    const { user, location } = open("/alerting/rules/r1/edit", "editor");
    const name = await screen.findByLabelText(t("alerting.editor.name"));
    await user.type(name, " neu");
    const crumbs = screen.getByRole("navigation", { name: t("shell.breadcrumbs") });
    await user.click(within(crumbs).getByRole("link", { name: RULE.name }));
    expect(await screen.findByRole("dialog")).toBeTruthy();
    expect(location().pathname).toBe("/alerting/rules/r1/edit");
  });

  it("draws the values of the last evaluation with the limit, and takes the shape it answered", async () => {
    const { user } = open("/alerting/rules/r1/edit", "editor", (s) => {
      s.areas.alerting.preview = { ...PREVIEW };
    });
    expect(await screen.findByText(t("alerting.editor.chart.before"))).toBeTruthy();
    await user.click(await screen.findByRole("button", { name: t("alerting.preview.run") }));
    expect(
      await screen.findByText(t("alerting.editor.chart.met", { met: 1, total: 2 }), {
        exact: false,
      }),
    ).toBeTruthy();
    // The limit moves with the field, the values stay those of the evaluation.
    const limit = screen.getByLabelText(t("alerting.editor.threshold"));
    await user.clear(limit);
    await user.type(limit, "200");
    expect(
      screen.getByText(t("alerting.editor.chart.met", { met: 2, total: 2 }), { exact: false }),
    ).toBeTruthy();
  });

  it("follows the shape of the answer instead of a choice", async () => {
    const { user } = open("/alerting/rules/r1/edit", "editor", (s) => {
      s.areas.alerting.preview = {
        ...PREVIEW,
        shape: "documents",
        series: [{ labels: {}, field: null, value: 3, conditionMet: false }],
      };
    });
    await user.click(await screen.findByRole("button", { name: t("alerting.preview.run") }));
    const when = screen.getByRole("region", { name: t("alerting.editor.q.when") });
    expect(
      await within(when).findByText(
        t("alerting.editor.yields", { what: t("alerting.editor.shapeWord.documents") }),
        { exact: false },
      ),
    ).toBeTruthy();
    const bar = screen.getByRole("region", { name: t("common.saveBar.label") });
    expect(
      within(bar).getByText(t("common.saveBar.one", { fields: t("alerting.editor.step.reduce") })),
    ).toBeTruthy();
  });

  it("offers \u201cCreate rule\u201d at the lower edge for a new rule", async () => {
    open("/alerting/rules/new", "editor");
    const bar = await screen.findByRole("region", { name: t("common.saveBar.label") });
    expect(within(bar).getByRole("button", { name: t("alerting.editor.create") })).toBeTruthy();
    expect(screen.queryByRole("switch", { name: t("alerting.editor.active") })).toBeNull();
  });
});

describe("the editor on a phone (board Redesign089, frame 18, D17)", () => {
  it("calls a saved rule unchanged in the bar, not new", async () => {
    stubPhone();
    open("/alerting/rules/r1/edit", "editor");
    const bar = await screen.findByRole("region", { name: t("common.saveBar.label") });
    expect(within(bar).getByText(t("common.saveBar.none"))).toBeTruthy();
    expect(within(bar).queryByText(t("common.saveBar.new"))).toBeNull();
  });

  it("calls a new rule new in the bar", async () => {
    stubPhone();
    open("/alerting/rules/new", "editor");
    const bar = await screen.findByRole("region", { name: t("common.saveBar.label") });
    expect(within(bar).getByText(t("common.saveBar.new"))).toBeTruthy();
  });

  it("evaluates from the bar at the lower edge and shows the result as a sheet from below", async () => {
    stubPhone();
    const { user, server } = open("/alerting/rules/r1/edit", "editor", (s) => {
      s.areas.alerting.preview = { ...PREVIEW };
    });
    const bar = await screen.findByRole("region", { name: t("common.saveBar.label") });
    // No preview beside the form, and the bar stands without changes.
    expect(screen.queryByRole("complementary", { name: t("alerting.preview.title") })).toBeNull();
    await user.click(within(bar).getByRole("button", { name: t("alerting.preview.run") }));
    const sheet = await screen.findByRole("dialog", { name: t("alerting.preview.title") });
    expect(sheet.className).toContain("drawer--bottom");
    // It runs at once.
    await waitFor(() =>
      expect(
        within(sheet).getByText(t("alerting.preview.count.series", { count: 2 })),
      ).toBeTruthy(),
    );
    expect(server.areas.alerting.rules).toHaveLength(1);
    await user.click(within(sheet).getByRole("button", { name: t("common.dialog.close") }));
    expect(screen.queryByRole("dialog", { name: t("alerting.preview.title") })).toBeNull();
  });
});

describe("a rule that could not be read", () => {
  it.each([
    { path: "/alerting/rules/new?from=r1", failed: "The rule to copy could not be loaded" },
    { path: "/alerting/rules/r1/edit", failed: "The rule could not be loaded" },
    { path: "/alerting/rules/r1", failed: "The rule could not be loaded" },
  ])("$path says so and loads on another try", async ({ path, failed }) => {
    let mend = () => {};
    const { user } = open(path, "editor", () => {
      mend = failWhile(/\/alerting\/rules\/r1$/).mend;
    });
    expect(await screen.findByRole("heading", { name: failed })).toBeTruthy();
    expect(screen.queryByText("Rule not found")).toBeNull();
    // Never an empty form in place of the copy.
    expect(screen.queryByLabelText("Name")).toBeNull();
    mend();
    await user.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.queryByRole("heading", { name: failed })).toBeNull());
    expect((await screen.findAllByText(/Umsatz West, Mittel über Ziel/)).length).toBeGreaterThan(0);
  });

  it.each([
    { path: "/alerting/rules/new?from=r9", gone: "Rule not found" },
    { path: "/alerting/rules/new?dashboard=d9&panel=p1", gone: "Panel not found" },
    { path: "/alerting/rules/new?dashboard=d1&panel=p9", gone: "Panel not found" },
  ])("$path does not open an empty form for what is gone", async ({ path, gone }) => {
    open(path, "editor", (server) => {
      addDashboard(server.areas.dashboards, "d1", { ...emptyModel("Sales"), panels: [PANEL] });
    });
    expect(await screen.findByRole("heading", { name: gone })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    expect(screen.queryByLabelText("Name")).toBeNull();
  });

  it("a rule from a panel waits for the panel that could not be read", async () => {
    let mend = () => {};
    const { user } = open("/alerting/rules/new?dashboard=d1&panel=p1", "editor", (server) => {
      addDashboard(server.areas.dashboards, "d1", { ...emptyModel("Sales"), panels: [PANEL] });
      mend = failWhile(/\/dashboards\/d1$/).mend;
    });
    const failed = "The panel for this rule could not be loaded";
    expect(await screen.findByRole("heading", { name: failed })).toBeTruthy();
    expect(screen.queryByLabelText("Name")).toBeNull();
    mend();
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByLabelText("Name")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: failed })).toBeNull();
  });
});
