import { screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { installFakeServer, TEST_USER } from "../../test/fakeServer";
import { renderApp } from "../../test/renderApp";
import { PG_ID } from "../datasources/test/fakeDatasources";
import { FAKE_STATUS_ON } from "./test/fakeAlerting";

/** How often each row's menu was drawn, by its label: a row that is drawn draws its menu. */
const drawn = vi.hoisted(() => new Map<string, number>());

vi.mock("../../components/ToolbarMenu", async (actual) => {
  const module = await actual<typeof import("../../components/ToolbarMenu")>();
  return {
    ...module,
    ToolbarMenu: (props: Parameters<typeof module.ToolbarMenu>[0]) => {
      drawn.set(props.label, (drawn.get(props.label) ?? 0) + 1);
      return <module.ToolbarMenu {...props} />;
    },
  };
});

const NOW = Date.parse("2026-12-31T12:00:00Z");

const rule = (id: string, name: string) => ({
  id,
  name,
  description: "",
  runbookUrl: null,
  datasourceId: PG_ID,
  query: { query: { sql: "SELECT 1" }, steps: [], variables: {} },
  queryHidden: false,
  dataHidden: false,
  rangeSecs: 600,
  reduce: { shape: "frame", function: "mean" },
  condition: { op: "gt", value: 400 },
  intervalSecs: 60,
  forSecs: 300,
  noDataState: "no_data",
  errorState: "error",
  labels: {},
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
  lastEvaluatedAt: NOW - 15_000,
  lastDurationMs: 12,
  lastError: null,
  skippedEvaluations: 0,
  state: "ok",
  stateSince: NOW - 600_000,
  pendingSince: null,
  instanceCounts: { ok: 2 },
});

beforeEach(() => {
  drawn.clear();
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
});
afterEach(() => {
  vi.useRealTimers();
  window.localStorage.clear();
});

function openRules() {
  const server = installFakeServer({
    signedIn: true,
    user: {
      ...TEST_USER,
      isServerAdmin: false,
      orgs: [{ id: "o1", name: "MouseWerk", role: "editor" }],
    },
  });
  server.areas.alerting.status = { ...FAKE_STATUS_ON };
  server.areas.alerting.rules = [rule("r1", "Queue depth"), rule("r2", "Queue age")];
  return { server, ...renderApp("/alerting") };
}

const draws = (name: string) => [...drawn].find(([label]) => label.includes(name))?.[1] ?? 0;

it("does not draw a row again while the search keeps it", async () => {
  const { user } = openRules();
  await screen.findByRole("row", { name: /Queue depth/ });
  await waitFor(() => expect(draws("Queue depth")).toBeGreaterThan(0));
  const field = screen.getByRole("searchbox");
  await user.type(field, "Queue");
  const before = draws("Queue depth");
  await user.type(field, " d");
  await waitFor(() => expect(screen.queryByRole("row", { name: /Queue age/ })).toBeNull());
  expect(draws("Queue depth")).toBe(before);
});

it("keeps the words about the time right in a row whose rule did not change", async () => {
  const { server, app } = openRules();
  const row = await screen.findByRole("row", { name: /Queue depth/ });
  expect(within(row).getByText("15s ago")).toBeTruthy();
  vi.setSystemTime(NOW + 25_000);
  // Only the other rule was checked again.
  server.areas.alerting.rules = [
    rule("r1", "Queue depth"),
    { ...rule("r2", "Queue age"), lastEvaluatedAt: NOW + 20_000 },
  ];
  await app.queryClient.invalidateQueries();
  await waitFor(() => expect(within(row).getByText("40s ago")).toBeTruthy());
});
