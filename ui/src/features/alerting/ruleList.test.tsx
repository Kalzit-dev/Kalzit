import { screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { translate } from "../../i18n/i18n";
import { installFakeServer, TEST_USER } from "../../test/fakeServer";
import { stubPhone } from "../../test/matchMedia";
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
    expect(listSentence(de, "de", RULE)).toBe("Mittelwert je Reihe größer als 400, 5 Minuten lang");
  });

  it("takes the state's since from the list, and a pending rule's end from its wait", () => {
    expect(stateSince(RULE)).toBeNull();
    expect(stateSince({ ...RULE, stateSince: 1000, pendingSince: null })).toEqual({
      since: 1000,
      firesAt: null,
    });
    expect(
      stateSince({ state: "pending", forSecs: 300, stateSince: 5000, pendingSince: 5000 }),
    ).toEqual({ since: 5000, firesAt: 305_000 });
    // Only a pending rule fires later; a firing rule's leftover wait is no end.
    expect(stateSince({ ...RULE, stateSince: 1000, pendingSince: 900 })?.firesAt).toBeNull();
    expect(stateSince({ state: null, forSecs: 0, stateSince: null })).toBeNull();
  });
});

describe("the rebuilt rule list (board Redesign089, frames 10 and 17)", () => {
  it("has four columns, the rule as a sentence, where it notifies, and its instances", async () => {
    const since = Date.now() - 2 * 60_000;
    const { server, user } = open("/alerting", "editor", (s) => {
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
    // "Since" comes with the list: no rule's detail is asked for until a row opens.
    expect(server.calls.filter((call) => call.path.endsWith("/alerting/rules/r1"))).toEqual([]);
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

  it("keeps the states behind one button on a phone", async () => {
    stubPhone();
    const { user } = open("/alerting", "editor", (s) => {
      s.areas.alerting.rules = [RULE as unknown as Record<string, unknown>];
    });
    const rule = { name: "Umsatz West über Ziel" };
    await screen.findByRole("link", rule);
    expect(screen.getByRole("searchbox", { name: t("alerting.rules.search") })).toBeTruthy();
    expect(screen.queryByRole("group", { name: t("alerting.rules.filterState") })).toBeNull();

    await user.click(screen.getByRole("button", { name: t("common.filter.title") }));
    const sheet = await screen.findByRole("dialog", { name: t("common.filter.title") });
    await user.click(within(sheet).getByRole("button", { name: /^Paused/ }));
    // It applies at once, and the button names the chosen state.
    expect(await screen.findByText(t("alerting.rules.noMatch"))).toBeTruthy();
    const named = t("common.filter.named", { name: t("alerting.state.paused") });
    expect(screen.getByText(named)).toBeTruthy();
    await user.click(within(sheet).getByRole("button", { name: t("common.filter.reset") }));
    expect(await screen.findByRole("link", rule)).toBeTruthy();
    expect(screen.queryByText(named)).toBeNull();
    // The sheet is closed, and the focus is on the button that opened it.
    expect(screen.queryByRole("dialog", { name: t("common.filter.title") })).toBeNull();
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: t("common.filter.title") }),
    );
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

  it("shows a rule with hidden data as states and counts only", async () => {
    const { user } = open("/alerting", "editor", (s) => {
      s.areas.alerting.rules = [
        {
          ...RULE,
          dataHidden: true,
          queryHidden: true,
          query: null,
          state: "error",
          instanceCounts: { firing: 2, error: 1 },
          // Code only, as the server sends it for hidden data.
          lastError: { code: "alerting.duplicate_series" },
        } as unknown as Record<string, unknown>,
      ];
      // Even if the answer held data, the list must not show it for a hidden rule.
      s.areas.alerting.instances = {
        r1: [
          instance("firing", Date.now() - 60_000, {
            fingerprint: "hidden-0",
            labels: { region: "Geheimstadt" },
            lastValue: 8_765.4,
          }),
          instance("error", Date.now() - 30_000, {
            fingerprint: "hidden-1",
            labels: {},
            lastValue: null,
            lastError: { code: "alerting.duplicate_series", params: { labels: "region=Nordheim" } },
          }),
        ],
      };
    });
    const row = await screen.findByRole("row", { name: /Umsatz West über Ziel/ });
    expect(screen.getByText(t("alerting.list.hiddenNote"))).toBeTruthy();
    // The count-only line, not "x of y series".
    expect(within(row).getByText(t("alerting.list.instances", { count: 2 }))).toBeTruthy();
    expect(within(row).queryByText(/of 3 series/)).toBeNull();
    expect(within(row).getByText(t("alerting.dataHidden.error"))).toBeTruthy();
    expect(within(row).getByText(/^since /)).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Instances of “Umsatz West über Ziel”" }));
    const list = await screen.findByRole("list", { name: "Instances of “Umsatz West über Ziel”" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(2);
    expect(within(list).getAllByText(t("alerting.dataHidden.labels"))).toHaveLength(2);
    expect(within(list).getByText(t("alerting.dataHidden.value"))).toBeTruthy();
    expect(within(list).getByText(t("alerting.dataHidden.error"))).toBeTruthy();
    const text = list.textContent ?? "";
    for (const leak of ["Geheimstadt", "Nordheim", "region", "8,765", "8765"]) {
      expect(text).not.toContain(leak);
    }
    expect(within(list).queryByRole("link", { name: /Silence/ })).toBeNull();
  });

  it("says when no source is opted in to alerting", async () => {
    open("/alerting", "editor", (s) => {
      s.areas.alerting.rules = [RULE as unknown as Record<string, unknown>];
      s.areas.alerting.sources = [];
    });
    expect(await screen.findByText(t("alerting.list.noSource"))).toBeTruthy();
    expect(screen.getByRole("link", { name: t("alerting.empty.toSources") })).toBeTruthy();
  });

  it("shows a skeleton with the toolbar while the rules load", async () => {
    let release = () => {};
    open("/alerting", "editor", (s) => {
      s.areas.alerting.rules = [RULE as unknown as Record<string, unknown>];
      release = s.holdNext("/api/orgs/o1/alerting/rules");
    });
    await waitFor(() =>
      expect(document.querySelector(".rule-list[aria-busy='true']")).not.toBeNull(),
    );
    expect(screen.getByRole("searchbox", { name: t("alerting.rules.search") })).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
    release();
    expect(await screen.findByRole("table")).toBeTruthy();
    expect(document.querySelector("[aria-busy='true']")).toBeNull();
  });

  it("says quietly when an opened rule's instances do not load, and asks only once", async () => {
    const { server, user } = open("/alerting", "editor", (s) => {
      s.areas.alerting.rules = [RULE as unknown as Record<string, unknown>];
      s.areas.alerting.instances = { r1: [instance("firing", Date.now() - 60_000)] };
      s.failNext("/api/orgs/o1/alerting/rules/r1", 500, "internal", "GET");
    });
    await screen.findByRole("row", { name: /Umsatz West über Ziel/ });
    await user.click(screen.getByRole("button", { name: "Instances of “Umsatz West über Ziel”" }));
    expect(
      await screen.findByText(new RegExp(t("alerting.list.instancesUnavailable"))),
    ).toBeTruthy();
    expect(screen.queryByRole("list", { name: "Instances of “Umsatz West über Ziel”" })).toBeNull();
    expect(server.calls.filter((call) => call.path.endsWith("/alerting/rules/r1"))).toHaveLength(1);
  });
});

describe("the rule list on a phone (board Redesign089, frame 18)", () => {
  it("draws one column of rules, state and since on top, and short tab names", async () => {
    stubPhone();
    const since = Date.now() - 2 * 60_000;
    open("/alerting", "editor", (s) => {
      s.areas.alerting.rules = [
        { ...RULE, stateSince: since, pendingSince: null } as unknown as Record<string, unknown>,
      ];
    });
    const list = await screen.findByRole("list", { name: t("alerting.tab.rules") });
    expect(screen.queryByRole("table")).toBeNull();
    const [row] = within(list).getAllByRole("listitem");
    if (row === undefined) throw new Error("no row");
    const lines = [...(row.querySelector(".rule-list__phone")?.children ?? [])].map(
      (line) => line.textContent,
    );
    expect(lines[0]).toMatch(/^Firing\s*since /);
    expect(lines[1]).toBe(RULE.name);
    expect(lines[2]).toBe(
      `${t("alerting.rules.seriesFiring", { firing: 2, total: 4 })} · ${listSentence(t, "en", RULE)}`,
    );
    expect(within(row).getByRole("link", { name: RULE.name }).getAttribute("href")).toBe(
      "/alerting/rules/r1",
    );
    expect(within(row).getByRole("button", { name: /Umsatz West über Ziel/ })).toBeTruthy();
    const tabs = screen.getByRole("navigation", { name: t("alerting.tabs") });
    expect(within(tabs).getByRole("link", { name: /^Silenced/ })).toBeTruthy();
    expect(within(tabs).getByRole("link", { name: /^Contacts/ })).toBeTruthy();
  });

  it("says an error's reason in place of the sentence", async () => {
    stubPhone();
    open("/alerting", "editor", (s) => {
      s.areas.alerting.rules = [
        {
          ...RULE,
          state: "error",
          instanceCounts: { error: 1 },
          lastError: { code: "alerts.eval_timeout", message: "" },
        } as unknown as Record<string, unknown>,
      ];
    });
    const list = await screen.findByRole("list", { name: t("alerting.tab.rules") });
    const third = list.querySelector(".rule-list__phone")?.children[2]?.textContent ?? "";
    expect(third).not.toContain(listSentence(t, "en", RULE));
    expect(third).not.toBe("");
  });
});
