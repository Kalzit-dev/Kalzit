import { act, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { translate } from "../../i18n/i18n";
import { failWhile } from "../../test/failWhile";
import { installFakeServer, TEST_USER } from "../../test/fakeServer";
import { holdBack } from "../../test/holdBack";
import { stubPhone } from "../../test/matchMedia";
import { renderApp } from "../../test/renderApp";
import { PG_ID } from "../datasources/test/fakeDatasources";
import { ALERTING_KEY, type HistoryEntry } from "./api";
import { instanceSegments, recentActivity } from "./ruleOverview";
import { FAKE_STATUS_ON } from "./test/fakeAlerting";

const t = (key: Parameters<typeof translate>[1], params?: Record<string, string | number>) =>
  translate("en", key, params ?? {});

const HOUR = 3_600_000;

const RULE = {
  id: "r1",
  name: "Umsatz je Region über Plan",
  description: "Der Umsatz einer Region liegt über dem Wochenplan.",
  runbookUrl: "https://wiki.shop.example/umsatz",
  datasourceId: PG_ID,
  query: { query: { sql: "SELECT ts AS time, amount FROM sales" }, steps: [], variables: {} },
  queryHidden: false,
  dataHidden: false,
  rangeSecs: 600,
  reduce: { shape: "frame", function: "last" },
  condition: { op: "gt", value: 350 },
  intervalSecs: 30,
  forSecs: 0,
  noDataState: "no_data",
  errorState: "error",
  labels: { team: "vertrieb" },
  reminderSecs: 14_400,
  paused: false,
  routing: "direct",
  contactPointIds: ["cp1"],
  dashboardId: null,
  panelId: null,
  version: 4,
  createdBy: "u1",
  createdAt: 0,
  updatedBy: "u1",
  updatedByName: "Mira Okafor",
  updatedAt: Date.now() - 2 * HOUR,
  lastEvaluatedAt: Date.now() - 15_000,
  lastDurationMs: 12,
  lastError: null,
  skippedEvaluations: 0,
  state: "firing",
  instanceCounts: { firing: 1, ok: 1 },
};

function instance(region: string, state: string, stateSince: number, value: number) {
  return {
    fingerprint: `f-${region}`,
    labels: { region },
    state,
    stateSince,
    pendingSince: null,
    lastEvaluatedAt: Date.now(),
    lastValue: value,
    lastError: null,
    lastNotifiedAt: null,
    lastNotifiedState: null,
    silencedBy: [],
  };
}

function entry(patch: Partial<HistoryEntry>): HistoryEntry {
  return {
    id: `h${Math.random()}`,
    ruleId: "r1",
    ruleName: RULE.name,
    fingerprint: "f-west",
    labels: { region: "west" },
    kind: "transition",
    fromState: "ok",
    toState: "firing",
    value: 485.01,
    error: null,
    silenceId: null,
    contactPointId: null,
    event: null,
    attempt: null,
    result: null,
    at: 0,
    ...patch,
  };
}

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
  server.areas.alerting.contactPoints = [
    { id: "cp1", name: "Vertrieb Bereitschaft", kind: "mail", language: "de", details: false },
  ];
  const now = Date.now();
  server.areas.alerting.instances = {
    r1: [
      instance("west", "firing", now - HOUR, 485.01),
      instance("ost", "ok", now - 30 * HOUR, 280.4),
    ],
  };
  server.areas.alerting.history = [
    entry({ id: "h1", at: now - HOUR }) as unknown as Record<string, unknown>,
    entry({
      id: "h2",
      kind: "delivery",
      fromState: null,
      toState: null,
      value: null,
      contactPointId: "cp1",
      event: "firing",
      attempt: 1,
      result: "ok",
      at: now - HOUR + 5_000,
    }) as unknown as Record<string, unknown>,
  ];
  setup?.(server);
  return { server, ...renderApp(path) };
}

afterEach(() => window.localStorage.clear());

describe("the parts of a rule's overview (board Redesign089, frame 11)", () => {
  it("draws each instance's states from its changes, or its state since when without one", () => {
    const from = 0;
    const to = 24 * HOUR;
    const segments = instanceSegments(
      [
        entry({ at: 10 * HOUR, fromState: "ok", toState: "pending" }),
        entry({ at: 11 * HOUR, fromState: "pending", toState: "firing" }),
      ],
      [
        { fingerprint: "f-west", state: "firing", stateSince: 11 * HOUR },
        { fingerprint: "f-ost", state: "ok", stateSince: 20 * HOUR },
        { fingerprint: "f-nord", state: "ok", stateSince: -5 * HOUR },
      ],
      from,
      to,
    );
    expect(segments.get("f-west")).toEqual([
      { state: "ok", from: 0, to: 10 * HOUR },
      { state: "pending", from: 10 * HOUR, to: 11 * HOUR },
      { state: "firing", from: 11 * HOUR, to },
    ]);
    // Before its first known state the strip stays empty.
    expect(segments.get("f-ost")).toEqual([{ state: "ok", from: 20 * HOUR, to }]);
    expect(segments.get("f-nord")).toEqual([{ state: "ok", from: 0, to }]);
  });

  it("never takes the changes of another instance with hidden data for an instance's own", () => {
    // `hidden-0` counts within one answer: here the rule's first instance, there the last changed.
    const segments = instanceSegments(
      [
        entry({
          at: 10 * HOUR,
          fromState: "ok",
          toState: "firing",
          fingerprint: "hidden-0",
          labels: {},
          dataHidden: true,
        }),
      ],
      [{ fingerprint: "hidden-0", state: "ok", stateSince: -5 * HOUR }],
      0,
      24 * HOUR,
    );
    expect(segments.get("hidden-0")).toEqual([{ state: "ok", from: 0, to: 24 * HOUR }]);
  });

  it("lists the last changes newest first, each with the deliveries that followed it", () => {
    const sent = (at: number, fingerprint: string | null) =>
      entry({ kind: "delivery", at, fingerprint, fromState: null, toState: null });
    const recent = recentActivity([
      sent(50, "f-west"),
      entry({ id: "a", at: 100 }),
      sent(110, "f-west"),
      entry({ id: "b", at: 200, fingerprint: "f-ost", fromState: "firing", toState: "ok" }),
      sent(210, null),
      sent(220, "f-west"),
    ]);
    expect(
      recent.map((item) => [item.change?.id ?? null, item.deliveries.map((d) => d.at)]),
    ).toEqual([
      ["b", [210]],
      ["a", [110, 220]],
      [null, [50]],
    ]);
    expect(recentActivity([entry({ at: 1 }), entry({ at: 2 }), entry({ at: 3 })], 2)).toHaveLength(
      2,
    );
  });
});

describe("a rule's overview with the alerting switch on (board Redesign089, frame 11, D9)", () => {
  it("shows the rule as a sentence, its instances, what happened, where it goes and its facts", async () => {
    open("/alerting/rules/r1", "editor");
    expect(await screen.findByRole("heading", { level: 1, name: RULE.name })).toBeTruthy();
    expect(screen.getByText(RULE.description)).toBeTruthy();
    const tabs = screen.getByRole("navigation", { name: t("alerting.overview.tabs") });
    expect(
      within(tabs)
        .getAllByRole("link")
        .map((link) => link.textContent),
    ).toEqual([t("alerting.overview.tab.overview"), t("alerting.overview.tab.history")]);
    expect(
      within(tabs)
        .getByRole("link", { name: t("alerting.overview.tab.overview") })
        .getAttribute("aria-current"),
    ).toBe("page");
    // The two sentences of the rule.
    expect(screen.getByText(/Fires when/).textContent).toMatch(/greater than 350/);

    const instances = await screen.findByRole("region", { name: t("alerting.overview.instances") });
    expect(
      within(instances).getByText(t("alerting.overview.firingOf", { firing: 1, total: 2 }), {
        exact: false,
      }),
    ).toBeTruthy();
    const rows = within(instances).getAllByRole("row");
    // Header, then firing before ok.
    expect(rows).toHaveLength(3);
    expect(within(rows[1] as HTMLElement).getByText("region=west")).toBeTruthy();
    expect(within(rows[1] as HTMLElement).getByText("485.01")).toBeTruthy();
    expect(
      within(rows[1] as HTMLElement).getByRole("link", { name: "Silence region=west" }),
    ).toBeTruthy();
    // The strip says its states in words.
    await waitFor(() =>
      expect(
        (rows[1] as HTMLElement).querySelector(".state-strip .visually-hidden")?.textContent,
      ).toMatch(/Firing from/),
    );

    const recent = screen.getByRole("region", { name: t("alerting.overview.recent") });
    expect(await within(recent).findByText(/Vertrieb Bereitschaft delivered/)).toBeTruthy();
    expect(
      within(recent)
        .getByRole("link", { name: t("alerting.overview.allHistory") })
        .getAttribute("href"),
    ).toBe("/alerting/rules/r1/history");

    const where = screen.getByRole("region", { name: t("alerting.overview.where") });
    expect(within(where).getByText("Directly to Vertrieb Bereitschaft (Mail).")).toBeTruthy();

    const facts = screen.getByRole("complementary", { name: t("alerting.overview.facts") });
    expect(within(facts).getByText("every 30 seconds over 10 minutes")).toBeTruthy();
    expect(within(facts).getByRole("link", { name: "wiki.shop.example/umsatz" })).toBeTruthy();

    const edit = screen.getByRole("link", { name: t("alerting.overview.edit") });
    expect(edit.getAttribute("href")).toBe("/alerting/rules/r1/edit");
    expect(
      screen.getByRole("link", { name: t("alerting.rules.silence") }).getAttribute("href"),
    ).toBe("/alerting/silences?rule=r1");
  });

  it("hides labels and values from someone who may not read the source", async () => {
    open("/alerting/rules/r1", "viewer", (s) => {
      s.areas.alerting.rules = [{ ...RULE, dataHidden: true, queryHidden: true }];
    });
    const instances = await screen.findByRole("region", { name: t("alerting.overview.instances") });
    expect(within(instances).getAllByText(t("alerting.dataHidden.labels")).length).toBe(2);
    expect(within(instances).getAllByText(t("alerting.dataHidden.value")).length).toBe(2);
    expect(within(instances).queryByText("485.01")).toBeNull();
    expect(screen.getByText(t("alerting.dataHidden.note"))).toBeTruthy();
    // A viewer neither edits nor silences.
    expect(screen.queryByRole("link", { name: t("alerting.overview.edit") })).toBeNull();
    expect(screen.queryByRole("link", { name: t("alerting.rules.silence") })).toBeNull();
  });

  it("sends a viewer from the editor's address to the overview", async () => {
    const { location } = open("/alerting/rules/r1/edit", "viewer");
    await waitFor(() => expect(location().pathname).toBe("/alerting/rules/r1"));
    expect(await screen.findByRole("heading", { level: 1, name: RULE.name })).toBeTruthy();
  });

  it("opens the editor under …/edit for an editor, with the way back to the overview", async () => {
    open("/alerting/rules/r1/edit", "editor");
    expect(await screen.findByRole("heading", { name: t("alerting.editor.q.when") })).toBeTruthy();
    const crumbs = screen.getByRole("navigation", { name: t("shell.breadcrumbs") });
    expect(within(crumbs).getByRole("link", { name: RULE.name }).getAttribute("href")).toBe(
      "/alerting/rules/r1",
    );
  });

  it("shows the rule's history as its own tab, and sends the organization's history there", async () => {
    const { location } = open("/alerting/history?rule=r1&hours=6", "editor");
    await waitFor(() => expect(location().pathname).toBe("/alerting/rules/r1/history"));
    expect(location().search).toEqual({ hours: 6 });
    expect(await screen.findByRole("heading", { level: 1, name: RULE.name })).toBeTruthy();
    // The rule is fixed: no choice of a rule.
    expect(screen.queryByRole("combobox", { name: t("alerting.history.ruleLabel") })).toBeNull();
    expect(
      await screen.findByRole("table", { name: t("alerting.history.tableCaption") }),
    ).toBeTruthy();
  });

  it("says when the rule is gone", async () => {
    open("/alerting/rules/nope", "editor");
    expect(
      await screen.findByRole("heading", { name: t("alerting.editor.notFound") }),
    ).toBeTruthy();
  });
});

describe("the overview of a rule on a phone (board Redesign089, frame 18)", () => {
  it("puts Stummschalten and Bearbeiten in the bar at the lower edge", async () => {
    stubPhone();
    open("/alerting/rules/r1", "editor");
    const bar = await screen.findByRole("region", { name: t("alerting.overview.actions") });
    expect(within(bar).getByRole("link", { name: t("alerting.rules.silence") })).toBeTruthy();
    expect(within(bar).getByRole("link", { name: t("alerting.overview.edit") })).toBeTruthy();
    // Once: not in the header as well.
    expect(screen.getAllByRole("link", { name: t("alerting.overview.edit") })).toHaveLength(1);
  });

  it("shows a viewer no bar", async () => {
    stubPhone();
    open("/alerting/rules/r1", "viewer");
    expect(await screen.findByRole("heading", { level: 1 })).toBeTruthy();
    expect(screen.queryByRole("region", { name: t("alerting.overview.actions") })).toBeNull();
  });
});

describe("a rule's editor address for someone who may not change rules (route table 19)", () => {
  it("sends a viewer from /edit to the rule's overview", async () => {
    const { location } = open("/alerting/rules/r1/edit", "viewer");
    await waitFor(() => expect(location().pathname).toBe("/alerting/rules/r1"));
    expect(await screen.findByRole("heading", { level: 1, name: RULE.name })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: t("alerting.editor.q.when") })).toBeNull();
    expect(screen.queryByRole("region", { name: t("common.saveBar.label") })).toBeNull();
  });

  it("keeps an editor at /edit", async () => {
    const { location } = open("/alerting/rules/r1/edit", "editor");
    expect(await screen.findByRole("heading", { name: t("alerting.editor.q.when") })).toBeTruthy();
    expect(location().pathname).toBe("/alerting/rules/r1/edit");
  });
});

describe("a refresh in the background", () => {
  /** What the timer does every 30 s, without the wait. */
  const refresh = (app: ReturnType<typeof open>["app"]) =>
    act(() => app.queryClient.refetchQueries({ queryKey: [ALERTING_KEY] }));

  it("that fails keeps the rule and what happened last", async () => {
    const { app } = open("/alerting/rules/r1", "editor");
    const recent = await screen.findByRole("list", { name: t("alerting.overview.recent") });
    expect(within(recent).getAllByRole("listitem").length).toBeGreaterThan(0);
    failWhile(/\/alerting\/(rules\/r1|history)/);
    await refresh(app);
    expect(screen.getByRole("heading", { level: 1, name: RULE.name })).toBeTruthy();
    expect(screen.getByRole("list", { name: t("alerting.overview.recent") })).toBeTruthy();
    expect(screen.queryByText(t("alerting.overview.recentFailed"))).toBeNull();
  });

  it.each([
    { status: 404, code: "not_found" },
    { status: 403, code: "forbidden" },
  ])("that answers $status takes the rule off the screen", async ({ status, code }) => {
    const { app } = open("/alerting/rules/r1", "editor");
    await screen.findByRole("heading", { level: 1, name: RULE.name });
    failWhile(/\/alerting\/rules\/r1$/, status, code);
    await refresh(app);
    expect(await screen.findByRole("heading", { name: "Rule not found" })).toBeTruthy();
    expect(screen.queryByRole("heading", { level: 1, name: RULE.name })).toBeNull();
  });

  it("does not ask again for a rule that is not there", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      open("/alerting/rules/r9", "editor");
      await screen.findByRole("heading", { name: "Rule not found" });
      const asked = () =>
        vi.mocked(globalThis.fetch).mock.calls.filter(([url]) => /\/rules\/r9$/.test(String(url)))
          .length;
      const before = asked();
      expect(before).toBeGreaterThan(0);
      await act(() => vi.advanceTimersByTimeAsync(95_000));
      expect(asked()).toBe(before);
    } finally {
      vi.useRealTimers();
    }
  });
});

it("says that what happened last could not be loaded, and loads it on another try", async () => {
  let mend = () => {};
  const { user } = open("/alerting/rules/r1", "editor", () => {
    mend = failWhile(/\/alerting\/history/).mend;
  });
  expect(await screen.findByText(t("alerting.overview.recentFailed"))).toBeTruthy();
  mend();
  await user.click(screen.getByRole("button", { name: t("common.retry") }));
  expect(await screen.findByRole("list", { name: t("alerting.overview.recent") })).toBeTruthy();
  // The button is gone with the notice: the keyboard goes on at the card, not at the page's top.
  await waitFor(() =>
    expect(document.activeElement).toBe(
      screen.getByRole("heading", { name: t("alerting.overview.recent") }),
    ),
  );
});

it("shows the states and the last error while the source, the changes and the contact points load", async () => {
  let rest = { answer: (_status?: number) => {} };
  open("/alerting/rules/r1", "editor", (server) => {
    server.areas.alerting.rules = [
      { ...RULE, lastError: { code: "alerts.eval_timeout", message: "" } } as unknown as Record<
        string,
        unknown
      >,
    ];
    rest = holdBack(/\/(datasources|history|contact-points)(\?|$)/);
  });
  const instances = await screen.findByRole("region", { name: t("alerting.overview.instances") });
  expect(within(instances).getByText("region=west")).toBeTruthy();
  expect(screen.getByText(/The last check failed/)).toBeTruthy();
  expect(screen.getByText(/Fires when/)).toBeTruthy();
  // The name of the source is not known yet: nothing says that it is deleted.
  expect(screen.queryByText(/Checked every/)).toBeNull();
  expect(screen.queryByText(/a deleted data source/)).toBeNull();
  expect(screen.queryByRole("region", { name: t("alerting.overview.where") })).toBeNull();
  rest.answer(500);
  expect(await screen.findByRole("region", { name: t("alerting.overview.where") })).toBeTruthy();
  expect(screen.queryByText(/a deleted data source/)).toBeNull();
  expect(screen.getByText("a data source", { selector: "dd" })).toBeTruthy();
});

it("says that the source is deleted only to someone who would see it", async () => {
  open("/alerting/rules/r1", "editor", (server) => {
    server.areas.alerting.rules = [
      { ...RULE, datasourceId: "gone", dataHidden: true } as unknown as Record<string, unknown>,
    ];
  });
  expect(await screen.findByText("a data source", { selector: "dd" })).toBeTruthy();
  expect(screen.queryByText(/a deleted data source/)).toBeNull();
});

it("says that the contact points could not be loaded, not that nobody is told", async () => {
  let mend = () => {};
  const { user } = open("/alerting/rules/r1", "editor", () => {
    mend = failWhile(/\/contact-points$/).mend;
  });
  const where = await screen.findByRole("region", { name: t("alerting.overview.where") });
  const failed = t("alerting.editor.contactPointsFailed");
  expect(await within(where).findByText(failed)).toBeTruthy();
  expect(within(where).queryByText(t("alerting.overview.directNone"))).toBeNull();
  mend();
  await user.click(within(where).getByRole("button", { name: t("common.retry") }));
  expect(await within(where).findByText(/Vertrieb Bereitschaft/)).toBeTruthy();
  expect(within(where).queryByText(failed)).toBeNull();
});
