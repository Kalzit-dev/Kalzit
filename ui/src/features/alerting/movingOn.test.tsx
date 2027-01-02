import { act, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { translate } from "../../i18n/i18n";
import { failWhile } from "../../test/failWhile";
import { installFakeServer, TEST_USER } from "../../test/fakeServer";
import { renderApp } from "../../test/renderApp";
import { nextSilenceChange } from "./api";
import { FAKE_STATUS_ON } from "./test/fakeAlerting";

/**
 * The alerting pages while things move on beside them: an open row, a silence that ends, an
 * instance that is gone, the address of the history (bug hunt 0.9.2; the ids are those of its
 * findings).
 */

const t = (key: Parameters<typeof translate>[1], params?: Record<string, string | number>) =>
  translate("en", key, params ?? {});

const HOUR = 3_600_000;

const RULE = {
  id: "r1",
  name: "Umsatz West",
  description: "",
  runbookUrl: null,
  datasourceId: "ds-pg",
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
  lastEvaluatedAt: 0,
  lastDurationMs: null,
  lastError: null,
  skippedEvaluations: 0,
  state: "firing",
  instanceCounts: { firing: 1 },
};

const instance = (region: string, state: string, patch: Record<string, unknown> = {}) => ({
  fingerprint: `fp-${region}`,
  labels: { region },
  state,
  stateSince: Date.now() - HOUR,
  pendingSince: null,
  firesAt: null,
  lastValue: 5,
  lastError: null,
  silencedBy: [],
  notifiedSilenced: false,
  ...patch,
});

const silence = (patch: Record<string, unknown>) => ({
  id: "s1",
  matchers: [{ label: "alertname", op: "=", value: "Umsatz West" }],
  startsAt: Date.now() - HOUR,
  endsAt: Date.now() + HOUR,
  comment: "Wartung",
  status: "active",
  createdBy: "u1",
  createdByName: "Jonas Weber",
  createdAt: 0,
  endedBy: null,
  endedByName: null,
  endedAt: null,
  ...patch,
});

type Server = ReturnType<typeof installFakeServer>;

function open(path: string, setup?: (server: Server) => void) {
  const server = installFakeServer({
    signedIn: true,
    user: {
      ...TEST_USER,
      isServerAdmin: false,
      orgs: [{ id: "o1", name: "MouseWerk", role: "editor" }],
    },
  });
  server.areas.alerting.status = { ...FAKE_STATUS_ON };
  server.areas.alerting.rules = [{ ...RULE }];
  setup?.(server);
  return { server, ...renderApp(path) };
}

afterEach(() => {
  vi.useRealTimers();
  window.localStorage.clear();
});

describe("an open row of the rules", () => {
  it("shows the instances the row above it speaks of (ALERTS-22)", async () => {
    const { user, server, app } = open("/alerting", (s) => {
      s.areas.alerting.instances = { r1: [instance("west", "firing")] };
    });
    await user.click(
      await screen.findByRole("button", {
        name: t("alerting.rules.instancesOf", { name: RULE.name }),
      }),
    );
    expect(await screen.findByText(/region=west/)).toBeTruthy();
    // Only the list is read again, as it does every 30 s.
    server.areas.alerting.rules[0] = { ...RULE, state: "ok", instanceCounts: { ok: 1 } };
    server.areas.alerting.instances = { r1: [instance("north", "ok")] };
    await act(async () => {
      await app.queryClient.refetchQueries({
        predicate: (query) => query.queryKey[0] === "alerting" && query.queryKey[2] === "rules",
      });
    });
    expect(await screen.findByText(/region=north/)).toBeTruthy();
    expect(screen.queryByText(/region=west/)).toBeNull();
  });
});

describe("one is not many (CRAWL-6)", () => {
  it("deletes the rule and its one instance", async () => {
    const { user } = open("/alerting");
    await user.click(
      await screen.findByRole("button", {
        name: t("alerting.rules.menu.label", { name: RULE.name }),
      }),
    );
    await user.click(
      await screen.findByRole("menuitem", { name: t("alerting.rules.menu.delete") }),
    );
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/^The rule and its instance are removed/)).toBeTruthy();
  });
});

describe("a silence whose time comes", () => {
  it("knows when the list has to be read again (ALERTS-23)", () => {
    const now = 1_000_000;
    const ending = { status: "active", startsAt: 0, endsAt: now + 5_000 } as const;
    const starting = { status: "pending", startsAt: now + 3_000, endsAt: now + HOUR } as const;
    const over = { status: "expired", startsAt: 0, endsAt: now - 5_000 } as const;
    expect(nextSilenceChange([], now)).toBe(false);
    expect(nextSilenceChange([over], now)).toBe(false);
    expect(nextSilenceChange([ending, over], now)).toBe(5_500);
    expect(nextSilenceChange([ending, starting], now)).toBe(3_500);
    // Over here, not yet on the server.
    expect(nextSilenceChange([{ ...ending, endsAt: now }], now)).toBe(10_000);
    expect(nextSilenceChange([{ ...ending, endsAt: now + 90 * 24 * HOUR }], now)).toBe(24 * HOUR);
  });

  it("leaves the list by itself when it ends (ALERTS-23)", async () => {
    const { server } = open("/alerting/silences", (s) => {
      s.areas.alerting.silences = [silence({ endsAt: Date.now() + 700 })];
    });
    const end = t("alerting.silences.endNamed", { matchers: "alertname=Umsatz West" });
    expect(await screen.findByRole("button", { name: end })).toBeTruthy();
    server.areas.alerting.silences = [silence({ status: "expired", endsAt: Date.now() + 700 })];
    await waitFor(() => expect(screen.queryByRole("button", { name: end })).toBeNull(), {
      timeout: 4_000,
    });
  });
});

describe("the dialog for a silence", () => {
  const WHY = new RegExp(`^${t("alerting.silences.q.why")}`);
  const PREVIEW = /\/silences\/preview/;

  /** Answers the lookup of affected instances with an error until `mend`. */
  function failLookup() {
    let failing = true;
    const answered = globalThis.fetch;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) =>
        failing && PREVIEW.test(String(input))
          ? new Response(JSON.stringify({ error: { code: "internal", message: "internal" } }), {
              status: 500,
              headers: { "Content-Type": "application/json" },
            })
          : answered(input, init),
      ),
    );
    return () => {
      failing = false;
    };
  }

  it("says that it could not look up, not that nothing matches (ALERTS-24)", async () => {
    let mend = () => {};
    const { user } = open("/alerting/silences?rule=r1", () => {
      mend = failLookup();
    });
    const dialog = await screen.findByRole("dialog");
    expect(await within(dialog).findByText(t("alerting.silences.affectedFailed"))).toBeTruthy();
    expect(within(dialog).queryByText(t("alerting.silences.affectedZero"))).toBeNull();
    mend();
    await user.click(within(dialog).getByRole("button", { name: t("common.retry") }));
    expect(await within(dialog).findByText(t("alerting.silences.affectedZero"))).toBeTruthy();
  });

  it("keeps what was typed when the rule is read again (ALERTS-28)", async () => {
    const { user, server, app } = open("/alerting/silences?rule=r1&fingerprint=fp-west", (s) => {
      s.areas.alerting.instances = { r1: [instance("west", "firing")] };
    });
    const dialog = await screen.findByRole("dialog");
    const reason = within(dialog).getByRole("textbox", { name: WHY });
    await user.type(reason, "Wartung am Lager");
    server.areas.alerting.instances = { r1: [] };
    server.areas.alerting.rules[0] = { ...RULE, name: "Umbenannt" };
    await act(async () => {
      await app.queryClient.refetchQueries({ queryKey: ["alerting"], type: "active" });
    });
    expect(reason.isConnected).toBe(true);
    expect((reason as HTMLInputElement).value).toBe("Wartung am Lager");
    expect(within(dialog).getByDisplayValue("west")).toBeTruthy();
  });

  it("saves what it filled in itself for an instance without labels of its own (ALERTS-20)", async () => {
    const { user, server } = open("/alerting/silences?rule=r1&fingerprint=fp-plain", (s) => {
      s.areas.alerting.instances = {
        r1: [instance("plain", "firing", { labels: { __field__: "amount" } })],
      };
    });
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByRole("textbox", { name: WHY }), "Wartung");
    await user.click(within(dialog).getByRole("button", { name: t("alerting.silences.save") }));
    await waitFor(() =>
      expect(server.areas.alerting.silences[0]?.matchers).toEqual([
        { label: "alertname", op: "=", value: RULE.name },
        { label: "__field__", op: "=", value: "amount" },
      ]),
    );
  });

  it("does not widen a link to one instance to the whole rule (ALERTS-29)", async () => {
    const { user, server } = open("/alerting/silences?rule=r1&fingerprint=fp-gone", (s) => {
      s.areas.alerting.instances = { r1: [instance("west", "firing")] };
    });
    const gone = await screen.findByText(t("alerting.silences.instanceGone", { rule: RULE.name }));
    expect(gone).toBeTruthy();
    expect(screen.queryByRole("textbox", { name: WHY })).toBeNull();
    expect(server.calls.some((call) => PREVIEW.test(call.path))).toBe(false);
    await user.click(screen.getByRole("button", { name: t("alerting.silences.wholeRule") }));
    expect(await screen.findByRole("textbox", { name: WHY })).toBeTruthy();
    expect(screen.queryByText(t("alerting.silences.instanceGone", { rule: RULE.name }))).toBeNull();
  });

  it("does not blame an instance on an old answer when its rule cannot be read again", async () => {
    const { app } = open("/alerting/rules/r1", (s) => {
      s.areas.alerting.instances = { r1: [instance("west", "firing")] };
    });
    await screen.findByRole("heading", { level: 1, name: RULE.name });
    failWhile(/\/rules\/r1$/);
    await act(async () => {
      await app.queryClient.refetchQueries({ queryKey: ["alerting"], type: "active" });
      await app.router.navigate({
        to: "/alerting/silences",
        search: { rule: "r1", fingerprint: "fp-new" },
      });
    });
    await screen.findByRole("heading", { level: 1, name: t("alerting.title") });
    await waitFor(() => expect(app.queryClient.isFetching()).toBe(0));
    expect(screen.queryByText(t("alerting.silences.instanceGone", { rule: RULE.name }))).toBeNull();
  });

  it("says that an instance with hidden data cannot be shown, not that it is gone", async () => {
    const { user } = open("/alerting/silences?rule=r1&fingerprint=fp-west", (s) => {
      s.areas.alerting.rules = [{ ...RULE, dataHidden: true, queryHidden: true }];
      s.areas.alerting.instances = {
        r1: [instance("west", "firing", { fingerprint: "hidden-0", labels: {} })],
      };
    });
    expect(
      await screen.findByText(t("alerting.silences.instanceHidden", { rule: RULE.name })),
    ).toBeTruthy();
    expect(screen.queryByText(t("alerting.silences.instanceGone", { rule: RULE.name }))).toBeNull();
    await user.click(screen.getByRole("button", { name: t("alerting.silences.wholeRule") }));
    expect(await screen.findByRole("textbox", { name: WHY })).toBeTruthy();
  });

  it("does not blame an instance while its rule cannot be read", async () => {
    open("/alerting/silences?rule=r1&fingerprint=fp-west", () => {
      failWhile(/\/rules\/r1$/);
    });
    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByText(t("alerting.silences.instanceGone", { rule: RULE.name }))).toBeNull();
  });
});

describe("the history", () => {
  const entry = (minutesAgo: number, from: string, to: string, region = "west") => ({
    id: `${region}-${minutesAgo}`,
    ruleId: "r1",
    ruleName: "Umsatz West",
    fingerprint: `fp-${region}`,
    labels: { region },
    kind: "transition",
    fromState: from,
    toState: to,
    value: null,
    error: null,
    silenceId: null,
    reason: null,
    contactPointId: null,
    event: null,
    attempt: null,
    result: null,
    at: Date.now() - minutesAgo * 60_000,
  });

  it("filtered by a state still ends the line where it ended (ALERTS-25)", async () => {
    const { container } = open("/alerting/history?state=firing", (s) => {
      s.areas.alerting.history = [
        entry(30, "firing", "ok"),
        entry(60, "ok", "firing"),
        // Never fired: the filter leaves its line out.
        entry(45, "ok", "no_data", "north"),
      ];
    }).view;
    const timeline = await screen.findByRole("region", { name: t("alerting.history.timeline") });
    expect(within(timeline).getAllByRole("listitem")).toHaveLength(1);
    expect(within(timeline).getByText("Umsatz West · west")).toBeTruthy();
    const tones = [...container.querySelectorAll(".alert-timeline__rows [data-tone]")].map((part) =>
      part.getAttribute("data-tone"),
    );
    expect(tones).toHaveLength(3);
    expect(tones[0]).toBe(tones[2]);
    expect(tones[1]).not.toBe(tones[0]);
  });

  const tonesOf = (container: HTMLElement) =>
    [...container.querySelectorAll(".alert-timeline__row .state-strip")].map((strip) =>
      [...strip.querySelectorAll("[data-tone]")].map((part) => part.getAttribute("data-tone")),
    );
  const timeline = () => screen.findByRole("region", { name: t("alerting.history.timeline") });

  it("draws the instance that fired when labels are hidden, not one of the same number", async () => {
    const hidden = (minutesAgo: number, from: string, to: string, region: string) => ({
      ...entry(minutesAgo, from, to, region),
      dataHidden: true,
    });
    const { container } = open("/alerting/history?state=firing", (s) => {
      s.areas.alerting.history = [
        // Changed last, so it is `hidden-0` among all changes; it never fired.
        hidden(10, "ok", "no_data", "north"),
        hidden(30, "firing", "ok", "west"),
        hidden(60, "ok", "firing", "west"),
      ];
    }).view;
    await timeline();
    expect(tonesOf(container)).toEqual([["success", "danger", "success"]]);
  });

  it("gives an instance with hidden data a line of its own for each answer of the list", async () => {
    const hidden = (minutesAgo: number, from: string, to: string, region: string) => ({
      ...entry(minutesAgo, from, to, region),
      dataHidden: true,
    });
    const { user, view } = open("/alerting/history", (s) => {
      s.areas.alerting.historyPageSize = 1;
      s.areas.alerting.history = [
        hidden(10, "ok", "no_data", "north"),
        hidden(60, "ok", "firing", "west"),
      ];
    });
    await timeline();
    await user.click(screen.getByRole("button", { name: t("alerting.history.more") }));
    await waitFor(() => expect(tonesOf(view.container)).toHaveLength(2));
    // `hidden-0` both times, and not the same instance: neither line goes on in the other.
    expect(tonesOf(view.container)).toEqual([["muted"], ["success", "danger"]]);
  });

  it("reads on until the timeline covers the filtered list", async () => {
    const { container } = open("/alerting/history?state=firing", (s) => {
      s.areas.alerting.historyPageSize = 2;
      s.areas.alerting.history = [
        entry(5, "ok", "no_data", "north"),
        entry(10, "no_data", "ok", "north"),
        entry(15, "ok", "no_data", "north"),
        entry(30, "firing", "ok"),
        entry(60, "ok", "firing"),
      ];
    }).view;
    await timeline();
    expect(tonesOf(container)).toEqual([["success", "danger", "success"]]);
    expect(screen.queryByText(/^The timeline covers only/)).toBeNull();
  });

  it("says so when there are too many changes to draw them all", async () => {
    open("/alerting/history?state=firing", (s) => {
      s.areas.alerting.historyPageSize = 1;
      s.areas.alerting.history = [
        ...Array.from({ length: 12 }, (_, i) =>
          i % 2 === 0
            ? entry(i + 1, "no_data", "ok", "north")
            : entry(i + 1, "ok", "no_data", "north"),
        ),
        entry(60, "ok", "firing"),
      ];
    });
    expect(
      await screen.findByText(t("alerting.history.timelineCut", { count: 10 })),
    ).toBeTruthy();
  });

  it("says that the timeline could not be read, and asks again", async () => {
    let mend = () => {};
    const { user } = open("/alerting/history?state=firing", (s) => {
      s.areas.alerting.history = [entry(30, "firing", "ok"), entry(60, "ok", "firing")];
      ({ mend } = failWhile(/\/history\?.*kind=transition/));
    });
    expect(await screen.findByText(t("alerting.history.timelineFailed"))).toBeTruthy();
    mend();
    await user.click(screen.getByRole("button", { name: t("common.retry") }));
    expect(await timeline()).toBeTruthy();
    expect(screen.queryByText(t("alerting.history.timelineFailed"))).toBeNull();
  });

  it("keeps the label box with the address on Back (ALERTS-26)", async () => {
    const { user, app } = open("/alerting/history");
    const box = await screen.findByLabelText<HTMLInputElement>(t("alerting.history.labelLabel"));
    await user.type(box, "region=west{Enter}");
    await waitFor(() =>
      expect(app.router.state.location.search).toMatchObject({ label: "region=west" }),
    );
    act(() => app.router.history.back());
    await waitFor(() => expect(app.router.state.location.search).not.toHaveProperty("label"));
    await waitFor(() => expect(box.value).toBe(""));
  });
});
