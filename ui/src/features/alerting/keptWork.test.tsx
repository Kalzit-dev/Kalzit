import { act, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { setLanguage, translate } from "../../i18n/i18n";
import { BUILT_IN_ROLE_PERMISSIONS, installFakeServer, TEST_USER } from "../../test/fakeServer";
import { renderApp } from "../../test/renderApp";
import { pickOption } from "../../test/select";
import { emptyModel, type PanelModel } from "../dashboards/model";
import { addDashboard } from "../dashboards/test/fakeDashboards";
import { addMongoSource, MONGO_ID, PG_ID } from "../datasources/test/fakeDatasources";
import { fakeProvisioned } from "../provisioning/test/fakeProvisioning";
import { FAKE_STATUS_ON } from "./test/fakeAlerting";

/**
 * What a person types in the rule editor stays, whatever the connection, the server or someone
 * else does meanwhile, and what the editor shows belongs to it (bug hunt 0.9.2; the ids are those
 * of its findings).
 */

const t = (key: Parameters<typeof translate>[1], params?: Record<string, string | number>) =>
  translate("en", key, params ?? {});

const RULE = {
  id: "r1",
  name: "Umsatz West",
  description: "",
  runbookUrl: null,
  datasourceId: PG_ID,
  query: { query: { sql: "SELECT 5 AS amount" }, steps: [], variables: {} },
  queryHidden: false,
  dataHidden: false,
  rangeSecs: 600,
  reduce: { shape: "frame", function: "max" },
  condition: { op: "gt", value: 1 },
  intervalSecs: 60,
  forSecs: 0,
  noDataState: "no_data",
  errorState: "error",
  labels: {},
  reminderSecs: 14_400,
  paused: false,
  routing: "direct",
  contactPointIds: [],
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

const PREVIEW = {
  evaluatedAt: Date.now(),
  datasourceOptedIn: true,
  shape: "frame",
  queryError: null,
  error: null,
  truncated: null,
  series: [{ labels: { region: "west" }, field: "amount", value: 7, conditionMet: true }],
  valueFields: ["amount"],
  labelFields: ["region"],
  skippedDocuments: 0,
  graph: null,
  steps: [],
  measureStep: null,
  instances: [{ labels: { region: "west" }, state: "firing", pendingTarget: null, value: 7 }],
  message: null,
};

const PATH = "/api/orgs/o1/alerting/rules/r1";

type Server = ReturnType<typeof installFakeServer>;

function open(path = "/alerting/rules/r1/edit", setup?: (server: Server) => void, role = "editor") {
  const server = installFakeServer({
    signedIn: true,
    user: {
      ...TEST_USER,
      isServerAdmin: false,
      orgs: [{ id: "o1", name: "MouseWerk", role }],
    },
    rolePermissions: {
      ...BUILT_IN_ROLE_PERMISSIONS,
      admin: [...(BUILT_IN_ROLE_PERMISSIONS.admin ?? []), "provisioning:read"],
    },
  });
  const alerting = server.areas.alerting;
  alerting.status = { ...FAKE_STATUS_ON };
  alerting.rules = [{ ...RULE }];
  alerting.sources = [
    { datasourceId: PG_ID, name: "Sales DB", kind: "postgres" },
    { datasourceId: MONGO_ID, name: "Shop", kind: "mongodb" },
  ];
  setup?.(server);
  const shown = renderApp(path);
  /** What a reconnect does: everything on screen is read again. */
  const readAgain = () =>
    act(async () => {
      await shown.app.queryClient.refetchQueries({ queryKey: ["alerting"], type: "active" });
    });
  /** Someone else saves the rule. */
  const colleague = (patch: Record<string, unknown>) => {
    const rule = alerting.rules[0] as typeof RULE;
    alerting.rules[0] = {
      ...rule,
      ...patch,
      version: rule.version + 1,
      updatedByName: "Lea Hoffmann",
    };
  };
  return { server, readAgain, colleague, ...shown };
}

const field = (key: Parameters<typeof translate>[1]) =>
  screen.findByLabelText<HTMLInputElement>(t(key), { exact: true });
const limit = () => field("alerting.editor.threshold");
const bar = () => screen.findByRole("region", { name: t("common.saveBar.label") });
const save = async () =>
  within(await bar()).getByRole("button", { name: t("common.saveBar.save") });
const conflict = (name: "conflictLoad" | "conflictOverwrite") =>
  screen.findByRole("button", { name: t(`alerting.editor.${name}`) });

async function fill(user: ReturnType<typeof open>["user"], input: HTMLElement, text: string) {
  await user.clear(input);
  await user.type(input, text);
}

afterEach(() => window.localStorage.clear());

describe("typed changes of a rule stay", () => {
  it("when a colleague saved and the rule is read again, with the choice at once (ALERTS-1)", async () => {
    const { user, server, readAgain, colleague } = open();
    await fill(user, await limit(), "4321");
    colleague({ description: "von jemand anderem" });
    await readAgain();
    expect((await limit()).value).toBe("4321");
    expect(screen.getByText(/Lea Hoffmann, version 2/)).toBeTruthy();
    await user.click(await conflict("conflictOverwrite"));
    await waitFor(() =>
      expect(server.areas.alerting.rules[0]?.condition).toEqual({ op: "gt", value: 4321 }),
    );
  });

  it("when the rule was paused in its own editor and is read again (ALERTS-1b)", async () => {
    const { user, server, readAgain } = open();
    await fill(user, await limit(), "4321");
    await user.click(screen.getByRole("switch", { name: t("alerting.editor.active") }));
    await waitFor(() => expect(server.areas.alerting.rules[0]?.paused).toBe(true));
    await readAgain();
    expect((await limit()).value).toBe("4321");
    expect(screen.queryByText(/Load their version/)).toBeNull();
    await user.click(await save());
    await waitFor(() =>
      expect(server.areas.alerting.rules[0]?.condition).toEqual({ op: "gt", value: 4321 }),
    );
  });

  it("when pausing answers with a colleague's save, which is not overwritten unseen", async () => {
    const { user, server, colleague } = open();
    await fill(user, await limit(), "4321");
    colleague({ description: "von jemand anderem" });
    await user.click(screen.getByRole("switch", { name: t("alerting.editor.active") }));
    expect(await conflict("conflictLoad")).toBeTruthy();
    expect(
      screen.getByRole<HTMLInputElement>("switch", { name: t("alerting.editor.active") }).checked,
    ).toBe(false);
    expect(server.areas.alerting.rules[0]?.description).toBe("von jemand anderem");
  });

  it("takes a colleague's save over while nothing was typed", async () => {
    const { readAgain, colleague } = open();
    await limit();
    colleague({ condition: { op: "gt", value: 99 } });
    await readAgain();
    await waitFor(async () => expect((await limit()).value).toBe("99"));
    expect(screen.queryByText(/Load their version/)).toBeNull();
  });

  it("when typed while the save ran (ALERTS-4)", async () => {
    const { user, server } = open();
    await fill(user, await limit(), "11");
    const answer = server.holdNext(PATH);
    await user.click(await save());
    await user.type(await field("alerting.editor.description"), "beim Speichern");
    answer();
    await waitFor(() => expect(server.areas.alerting.rules[0]?.version).toBe(2));
    // What was saved is no change any more; what came after is.
    expect(
      await screen.findByText(
        t("common.saveBar.one", { fields: t("alerting.editor.description") }),
      ),
    ).toBeTruthy();
    expect((await field("alerting.editor.description")).value).toBe("beim Speichern");
    await waitFor(async () => expect((await save()).getAttribute("aria-busy")).not.toBe("true"));
    await user.click(await save());
    await waitFor(() =>
      expect(server.areas.alerting.rules[0]).toMatchObject({
        description: "beim Speichern",
        condition: { op: "gt", value: 11 },
        version: 3,
      }),
    );
  });
});

describe("a rule that is being created", () => {
  const CREATE = "/api/orgs/o1/alerting/rules";

  /** A new rule's form, filled in as a copy, its save not answered yet. */
  async function creating() {
    const shown = open("/alerting/rules/new?from=r1");
    const { user, server } = shown;
    await fill(user, await field("alerting.editor.name"), "Neu");
    const answer = server.holdNext(CREATE);
    await user.click(await screen.findByRole("button", { name: t("alerting.editor.create") }));
    return { ...shown, answer };
  }

  it("keeps what is typed until the answer comes, as a change of the new rule", async () => {
    const { user, server, app, answer } = await creating();
    await user.type(await field("alerting.editor.description"), "beim Anlegen");
    answer();
    await waitFor(() => expect(server.areas.alerting.rules).toHaveLength(2));
    expect(await screen.findByRole("heading", { level: 1, name: "Neu" })).toBeTruthy();
    expect((await field("alerting.editor.description")).value).toBe("beim Anlegen");
    await waitFor(async () => expect((await save()).getAttribute("aria-busy")).not.toBe("true"));
    await user.click(await save());
    const made = () => server.areas.alerting.rules.filter((rule) => rule.id !== "r1");
    await waitFor(() =>
      expect(made()).toMatchObject([{ name: "Neu", description: "beim Anlegen", version: 2 }]),
    );
    // Saved as a whole: on to its page, no second rule and no question.
    await waitFor(() =>
      expect(app.router.state.location.pathname).toBe(`/alerting/rules/${made()[0]?.id}`),
    );
  });

  it("goes on to its page when nothing was typed meanwhile", async () => {
    const { app, answer } = await creating();
    answer();
    await waitFor(() =>
      expect(app.router.state.location.pathname).toMatch(/^\/alerting\/rules\/(?!new$)[^/]+$/),
    );
  });
});

describe("the ways out of a conflict", () => {
  it("lets the next save through after the saved version was loaded (ALERTS-2)", async () => {
    const { user, server, colleague } = open();
    await fill(user, await limit(), "11");
    colleague({ description: "von jemand anderem" });
    await user.click(await save());
    await user.click(await conflict("conflictLoad"));
    expect((await limit()).value).toBe("1");
    expect((await field("alerting.editor.description")).value).toBe("von jemand anderem");
    // The loaded version is the saved one: nothing is unsaved.
    expect(screen.queryByRole("region", { name: t("common.saveBar.label") })).toBeNull();
    await fill(user, await limit(), "22");
    await user.click(await save());
    await waitFor(() =>
      expect(server.areas.alerting.rules[0]?.condition).toEqual({ op: "gt", value: 22 }),
    );
  });

  it("says why 'Save mine anyway' failed, and keeps both ways (ALERTS-3)", async () => {
    const { user, server, colleague } = open();
    await fill(user, await limit(), "11");
    colleague({ description: "von jemand anderem" });
    await user.click(await save());
    server.failNext(PATH, 500, "internal", "PUT");
    await user.click(await conflict("conflictOverwrite"));
    expect(await screen.findByText(t("errors.internal"))).toBeTruthy();
    await user.click(await conflict("conflictOverwrite"));
    await waitFor(() =>
      expect(server.areas.alerting.rules[0]?.condition).toEqual({ op: "gt", value: 11 }),
    );
    await waitFor(() => expect(screen.queryByText(t("errors.internal"))).toBeNull());
  });

  it("never saves a field that holds no number over the other version", async () => {
    const { user, server, readAgain, colleague } = open();
    await user.clear(await limit());
    colleague({ description: "von jemand anderem" });
    await readAgain();
    await user.click(await conflict("conflictOverwrite"));
    expect(await screen.findByText(t("alerting.editor.error.number"))).toBeTruthy();
    expect(server.areas.alerting.saved).toEqual([]);
  });
});

describe("the preview belongs to what is edited", () => {
  const evaluate = () => screen.findByRole("button", { name: t("alerting.preview.run") });

  it("an answer for the old source leaves the new source's kind (ALERTS-5)", async () => {
    const { user, server } = open(undefined, (s) => {
      s.areas.alerting.preview = { ...PREVIEW };
    });
    const answer = server.holdNext("/api/orgs/o1/alerting/rules/preview");
    await user.click(await evaluate());
    await pickOption(user, await field("alerting.editor.source"), "Shop");
    answer();
    expect(await screen.findByText(t("alerting.preview.outdated"))).toBeTruthy();
    expect(
      screen.getByText(
        t("alerting.editor.yields", { what: t("alerting.editor.shapeWord.documents") }),
        { exact: false },
      ),
    ).toBeTruthy();
    // Nor are the old source's values drawn in the condition of the new one.
    expect(screen.getByText(t("alerting.editor.chart.before"))).toBeTruthy();
  });

  it("keeps its own condition beside its values and says that it is old (ALERTS-8)", async () => {
    const { user } = open(undefined, (s) => {
      s.areas.alerting.preview = { ...PREVIEW };
    });
    await user.click(await evaluate());
    const side = screen.getByRole("complementary", { name: t("alerting.preview.title") });
    await within(side).findByRole("table");
    expect(within(side).queryByText(t("alerting.preview.outdated"))).toBeNull();
    await fill(user, await limit(), "1000");
    expect(within(side).getByText(t("alerting.preview.outdated"))).toBeTruthy();
    expect(within(side).getByText("> 1")).toBeTruthy();
    expect(side.textContent).not.toContain("1,000");
    // A name changes no result.
    await fill(user, await limit(), "1");
    await user.type(await field("alerting.editor.name"), " neu");
    expect(within(side).queryByText(t("alerting.preview.outdated"))).toBeNull();
    // One series is not "1 series" by chance: German says "1 Reihe" (CRAWL-6).
    act(() => setLanguage("de"));
    expect(await screen.findByText("1 Reihe")).toBeTruthy();
  });
});

describe("the chart of the condition", () => {
  it("drops the values once the query or the function is another one", async () => {
    const { user } = open(undefined, (s) => {
      s.areas.alerting.preview = { ...PREVIEW };
    });
    const before = t("alerting.editor.chart.before");
    const run = await screen.findByRole("button", { name: t("alerting.preview.run") });
    await user.click(run);
    await waitFor(() => expect(screen.queryByText(before)).toBeNull());
    // Another limit judges the same values.
    await fill(user, await limit(), "3");
    expect(screen.queryByText(before)).toBeNull();
    await pickOption(user, await field("alerting.editor.fromEach"), "min");
    expect(await screen.findByText(before)).toBeTruthy();
  });
});

describe("numbers as the page writes them", () => {
  it("stores ten thousand for 10,000 and asks back for 10.000 (ALERTS-9)", async () => {
    const { user, server } = open();
    await fill(user, await limit(), "10.000");
    await user.click(await save());
    expect(
      await screen.findByText(
        t("alerting.editor.error.numberTwoWays", { large: "10000", small: "10" }),
      ),
    ).toBeTruthy();
    expect(server.areas.alerting.saved).toEqual([]);
    // Its own sign in the wrong place: the smaller reading is written so that it can be typed.
    await fill(user, await limit(), "1,2555");
    await user.click(await save());
    expect(
      await screen.findByText(
        t("alerting.editor.error.numberTwoWays", { large: "12555", small: "1.2555" }),
      ),
    ).toBeTruthy();
    await fill(user, await limit(), "10,000");
    await user.click(await save());
    await waitFor(() =>
      expect(server.areas.alerting.rules[0]?.condition).toEqual({ op: "gt", value: 10_000 }),
    );
  });
});

describe("a rule from a panel", () => {
  it("of a document source starts as a rule for documents (ALERTS-6)", async () => {
    const panel: PanelModel = {
      id: "p1",
      type: "table",
      title: "Orders",
      grid: { x: 0, y: 0, w: 12, h: 8 },
      targets: [
        {
          refId: "A",
          datasourceId: MONGO_ID,
          query: { operation: "find", collection: "orders", filter: {} },
        },
      ],
      transformations: [],
      options: {},
      fieldConfig: {},
    };
    open("/alerting/rules/new?dashboard=d1&panel=p1", (s) => {
      addMongoSource(s.areas.datasources);
      addDashboard(s.areas.dashboards, "d1", { ...emptyModel("Shop"), panels: [panel] });
    });
    expect(
      await screen.findByText(
        t("alerting.editor.yields", { what: t("alerting.editor.shapeWord.documents") }),
        { exact: false },
      ),
    ).toBeTruthy();
  });
});

describe("a rule from files", () => {
  it("can be paused in its editor, as the page says (ALERTS-13)", async () => {
    const { user, server } = open(
      undefined,
      (s) => {
        s.areas.provisioning.resources = [
          fakeProvisioned({ kind: "alertRule", resourceId: "r1", name: RULE.name }),
        ];
      },
      "admin",
    );
    await screen.findByRole("button", { name: t("provisioning.badge.managed") });
    expect((await limit()).readOnly).toBe(true);
    await user.click(screen.getByRole("switch", { name: t("alerting.editor.active") }));
    await waitFor(() => expect(server.areas.alerting.rules[0]?.paused).toBe(true));
  });
});
