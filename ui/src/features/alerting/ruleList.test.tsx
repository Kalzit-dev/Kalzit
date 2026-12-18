import { screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { translate } from "../../i18n/i18n";
import { overrideSwitch } from "../../lib/switches";
import { installFakeServer, TEST_USER } from "../../test/fakeServer";
import { renderApp } from "../../test/renderApp";
import { PG_ID } from "../datasources/test/fakeDatasources";
import type { Rule } from "./api";
import { stateSince } from "./RuleList";
import { listSentence } from "./sentence";
import { FAKE_STATUS_ON, FAKE_STATUS_ROUTING } from "./test/fakeAlerting";

const t = (key: Parameters<typeof translate>[1], params?: Record<string, string | number>) =>
  translate("en", key, params ?? {});

const RULE: Rule = {
  id: "r1",
  name: "Umsatz West über Ziel",
  description: "",
  runbookUrl: null,
  datasourceId: PG_ID,
  query: { query: { sql: "SELECT ts AS time, amount FROM sales" }, steps: [], variables: {} },
  queryHidden: false,
  dataHidden: false,
  rangeSecs: 600,
  reduce: { shape: "frame", function: "mean" },
  condition: { op: "gt", value: 400 },
  intervalSecs: 60,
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
  lastEvaluatedAt: Date.now() - 15_000,
  lastDurationMs: 12,
  lastError: null,
  skippedEvaluations: 0,
  state: "firing",
  instanceCounts: { firing: 2, ok: 2 },
};

function instance(state: string, stateSince: number, patch: Record<string, unknown> = {}) {
  return {
    fingerprint: `f-${state}-${stateSince}`,
    labels: { region: state },
    state,
    stateSince,
    pendingSince: null,
    lastEvaluatedAt: Date.now(),
    lastValue: 485.01,
    lastError: null,
    lastNotifiedAt: null,
    lastNotifiedState: null,
    silencedBy: [],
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
  setup?.(server);
  return { server, ...renderApp(path) };
}

beforeEach(() => overrideSwitch("alerting", true));
afterEach(() => window.localStorage.clear());

describe("the rule as a short sentence (board Redesign089, frame 10)", () => {
  it("names what is checked, the condition and how long it must hold", () => {
    expect(listSentence(t, "en", RULE)).toBe("Mean per series greater than 400 for 5 minutes");
    expect(listSentence(t, "en", { ...RULE, forSecs: 0 })).toBe("Mean per series greater than 400");
    expect(
      listSentence(t, "en", {
        ...RULE,
        forSecs: 0,
        reduce: { shape: "documents", mode: "field", function: "max", path: "$.queue.depth" },
        condition: { op: "gt", value: 200 },
      }),
    ).toBe("Largest value of $.queue.depth greater than 200");
    const de = (key: Parameters<typeof translate>[1], params?: Record<string, string | number>) =>
      translate("de", key, params ?? {});
    expect(listSentence(de, "de", RULE)).toBe("Mittelwert je Serie größer als 400, 5 Minuten lang");
  });

  it("takes the state's since from the earliest instance in it, and a pending rule's end", () => {
    expect(stateSince(RULE, [])).toBeNull();
    expect(
      stateSince(RULE, [
        { state: "firing", stateSince: 2000, pendingSince: null },
        { state: "firing", stateSince: 1000, pendingSince: null },
        { state: "ok", stateSince: 10, pendingSince: null },
      ]),
    ).toEqual({ since: 1000, firesAt: null });
    expect(
      stateSince({ state: "pending", forSecs: 300 }, [
        { state: "pending", stateSince: 5000, pendingSince: 5000 },
      ]),
    ).toEqual({ since: 5000, firesAt: 305_000 });
    expect(stateSince({ state: null, forSecs: 0 }, [])).toBeNull();
  });
});

describe("the rebuilt rule list (board Redesign089, frames 10 and 17)", () => {
  it("has four columns, the rule as a sentence, where it notifies, and its instances", async () => {
    const since = Date.now() - 2 * 60_000;
    const { user } = open("/alerting", "editor", (s) => {
      s.areas.alerting.rules = [RULE as unknown as Record<string, unknown>];
      s.areas.alerting.contactPoints = [
        { id: "cp1", name: "Vertrieb Bereitschaft", kind: "mail", language: "de", details: false },
      ];
      s.areas.alerting.instances = {
        r1: [instance("firing", since), instance("ok", since - 60_000, { lastValue: 280.4 })],
      };
    });
    const table = await screen.findByRole("table");
    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((cell) => cell.textContent),
    ).toEqual([
      t("alerting.rules.column.expand"),
      t("alerting.rules.column.state"),
      t("alerting.rules.column.rule"),
      t("alerting.list.col.since"),
      t("alerting.list.col.checked"),
      t("alerting.rules.column.actions"),
    ]);
    const row = screen.getByRole("row", { name: /Umsatz West über Ziel/ });
    expect(within(row).getByText(/Mean per series greater than 400 for 5 minutes/)).toBeTruthy();
    expect(within(row).getByText("→ direct · Vertrieb Bereitschaft")).toBeTruthy();
    expect(within(row).getByText("2 of 4 series")).toBeTruthy();
    expect(await within(row).findByText(/^since /)).toBeTruthy();
    // The header holds only "New rule"; "Silence" moved to the instances and the row menu.
    expect(screen.queryByRole("link", { name: t("alerting.silences.add") })).toBeNull();
    expect(screen.getByText(t("alerting.rules.leadRedesign"))).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Instances of “Umsatz West über Ziel”" }));
    const list = await screen.findByRole("list", { name: "Instances of “Umsatz West über Ziel”" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(2);
    expect(within(list).getByText("485.01")).toBeTruthy();
    expect(within(list).getByRole("link", { name: "Silence region=firing" })).toBeTruthy();
  });

  it("orders the tabs in two groups with a divider between them", async () => {
    open("/alerting", "editor", (s) => {
      s.areas.alerting.status = { ...FAKE_STATUS_ROUTING };
      s.areas.alerting.rules = [RULE as unknown as Record<string, unknown>];
    });
    const nav = await screen.findByRole("navigation", { name: t("alerting.tabs") });
    const names = within(nav)
      .getAllByRole("link")
      .map((link) => link.textContent?.replace(/\s*\d+$/, ""));
    expect(names).toEqual([
      t("alerting.tab.rules"),
      t("alerting.tab.silences"),
      t("alerting.tab.history"),
      t("alerting.tab.contactPoints"),
      t("alerting.tab.policies"),
    ]);
    expect(nav.querySelectorAll(".tabs__divider")).toHaveLength(1);
  });

  it("filters with tags and offers a way back when nothing matches", async () => {
    const { user } = open("/alerting", "editor", (s) => {
      s.areas.alerting.rules = [RULE as unknown as Record<string, unknown>];
    });
    await screen.findByRole("link", { name: "Umsatz West über Ziel" });
    const paused = screen.getByRole("button", { name: /^Paused/ });
    expect(paused.getAttribute("aria-pressed")).toBe("false");
    await user.click(paused);
    expect(await screen.findByText(t("alerting.rules.noMatch"))).toBeTruthy();
    expect(screen.getByRole("button", { name: /^Paused/ }).getAttribute("aria-pressed")).toBe(
      "true",
    );
    await user.click(screen.getByRole("button", { name: t("alerting.list.reset") }));
    expect(await screen.findByRole("link", { name: "Umsatz West über Ziel" })).toBeTruthy();
  });

  it("says an error's reason in the row and a paused rule's author under since", async () => {
    open("/alerting", "editor", (s) => {
      s.areas.alerting.rules = [
        {
          ...RULE,
          id: "r2",
          name: "Lieferpfad",
          state: "error",
          instanceCounts: { error: 1 },
          lastError: { code: "alerting.timeout", params: {} },
        } as unknown as Record<string, unknown>,
        {
          ...RULE,
          id: "r3",
          name: "Einzelverkauf",
          paused: true,
          state: null,
          instanceCounts: {},
        } as unknown as Record<string, unknown>,
      ];
    });
    const error = await screen.findByRole("row", { name: /Lieferpfad/ });
    expect(within(error).getByText(t("alerting.evalError.timeout"))).toBeTruthy();
    const paused = screen.getByRole("row", { name: /Einzelverkauf/ });
    expect(within(paused).getByText("paused by Mira Okafor")).toBeTruthy();
  });

  it("shows a viewer a note instead of the actions that change", async () => {
    open("/alerting", "viewer", (s) => {
      s.areas.alerting.rules = [RULE as unknown as Record<string, unknown>];
    });
    expect(await screen.findByText(t("alerting.list.readOnly"))).toBeTruthy();
    expect(screen.queryByRole("link", { name: /New rule/ })).toBeNull();
  });

  it("shows the first steps with their state while there is no rule", async () => {
    open("/alerting", "admin", (s) => {
      s.areas.alerting.rules = [];
      s.areas.alerting.sources = [{ datasourceId: PG_ID, name: "Sales DB", kind: "postgres" }];
    });
    const steps = await screen.findByRole("list", { name: t("alerting.list.firstSteps") });
    expect(within(steps).getAllByRole("listitem")).toHaveLength(3);
    expect(
      await within(steps).findByText(t("alerting.list.stepSourceDone", { name: "Sales DB" })),
    ).toBeTruthy();
    expect(screen.getByText(t("alerting.list.stepsDone", { done: 1 }))).toBeTruthy();
    expect(
      within(steps).getByRole("link", { name: t("alerting.list.stepPointAction") }),
    ).toBeTruthy();
  });

  it("names a list that did not load and tries again", async () => {
    const { server, user } = open("/alerting", "editor", (s) => {
      s.failNext("/api/orgs/o1/alerting/rules", 500, "internal", "GET");
    });
    expect(
      await screen.findByRole("heading", { name: t("alerting.list.loadFailed") }),
    ).toBeTruthy();
    const before = server.calls.length;
    await user.click(screen.getByRole("button", { name: t("common.retry") }));
    await waitFor(() => expect(server.calls.length).toBeGreaterThan(before));
  });

  it("keeps the old list without the switch", async () => {
    overrideSwitch("alerting", false);
    open("/alerting", "editor", (s) => {
      s.areas.alerting.rules = [RULE as unknown as Record<string, unknown>];
    });
    expect(await screen.findByText(t("alerting.rules.lead"))).toBeTruthy();
    expect(screen.queryByRole("columnheader", { name: t("alerting.list.col.checked") })).toBeNull();
  });
});
