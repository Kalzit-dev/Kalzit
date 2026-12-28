import { act, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installFakeServer, TEST_USER } from "../../test/fakeServer";
import { renderApp } from "../../test/renderApp";
import { pickOption } from "../../test/select";
import { PG_ID } from "../datasources/test/fakeDatasources";
import { emptyModel, type PanelModel } from "./model";
import { addDashboard } from "./test/fakeDashboards";

/**
 * Panels whose queries take longer than the refresh interval, through the whole app: the fake
 * server holds the answers back while the test moves the clock.
 */

const INTERVAL_S = 60;

function sqlPanel(id: string, title: string, datasourceId = PG_ID, y = 0): PanelModel {
  return {
    id,
    type: "table",
    title,
    grid: { x: 0, y, w: 12, h: 8 },
    targets: [
      { refId: "A", datasourceId, query: { sql: "SELECT * FROM orders WHERE r = $region" } },
    ],
    transformations: [],
    options: {},
    fieldConfig: {},
  };
}

function setup(panels: PanelModel[] = [sqlPanel("p1", "Orders")], refreshSeconds = INTERVAL_S) {
  const server = installFakeServer({
    signedIn: true,
    user: { ...TEST_USER, isServerAdmin: false, orgs: [{ id: "o1", name: "Org", role: "viewer" }] },
  });
  const fake = server.areas.dashboards;
  addDashboard(fake, "d-main", {
    ...emptyModel("Main"),
    refreshSeconds,
    variables: [{ name: "region", type: "custom", options: ["eu", "us"] }],
    panels,
  });
  return { fake, ...renderApp("/dashboards/d-main") };
}

/** The next automatic refresh comes, and what it starts is sent. */
async function refreshes(seconds = INTERVAL_S) {
  await act(() => vi.advanceTimersByTimeAsync(seconds * 1000));
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
});
afterEach(() => {
  vi.useRealTimers();
});

describe("an automatic refresh while a panel's queries still run", () => {
  it("lets them finish, and the refresh after the answer runs again", async () => {
    const { fake } = setup();
    // A server that allows a query two and a half minutes.
    fake.answerWithinSecs = 310;
    fake.holdPanelQueries = true;
    await waitFor(() => expect(fake.panelQueries).toHaveLength(1));
    await refreshes();
    await refreshes();
    expect(fake.panelQueries).toHaveLength(1);
    // The first request was never given up: its answer is what the panel shows.
    act(() => fake.release());
    const panel = await screen.findByRole("article", { name: "Orders" });
    await waitFor(() => expect(panel.getAttribute("aria-busy")).toBe("false"));
    expect(await within(panel).findByRole("table")).toBeTruthy();
    expect(fake.panelQueries).toHaveLength(1);
    await refreshes();
    await waitFor(() => expect(fake.panelQueries).toHaveLength(2));
    const [first, second] = fake.panelQueries.map((q) => q.body.timeRange);
    expect((second?.to ?? 0) - (first?.to ?? 0)).toBeGreaterThanOrEqual(3 * INTERVAL_S * 1000);
  });

  it("says from when the data on screen is", async () => {
    const { fake } = setup();
    const panel = await screen.findByRole("article", { name: "Orders" });
    await within(panel).findByRole("table");
    expect(within(panel).queryByText(/^As of/)).toBeNull();
    fake.holdPanelQueries = true;
    await refreshes();
    await waitFor(() => expect(fake.panelQueries).toHaveLength(2));
    // One run on its way is a usual refresh; the next one that is left out is said.
    expect(within(panel).queryByText(/^As of/)).toBeNull();
    await refreshes();
    const note = await within(panel).findByText(/^As of \d/);
    expect(note.getAttribute("title")).toMatch(
      /^The panel’s queries were still running at the last automatic refresh, so it was left out\.$/,
    );
    act(() => fake.release());
    await waitFor(() => expect(panel.getAttribute("aria-busy")).toBe("false"));
    await refreshes();
    await waitFor(() => expect(fake.panelQueries).toHaveLength(3));
    await waitFor(() => expect(within(panel).queryByText(/^As of/)).toBeNull());
  });

  it("is replaced at once by another range, another value and the Refresh button", async () => {
    const { fake, user } = setup();
    await waitFor(() => expect(fake.panelQueries).toHaveLength(1));
    fake.holdPanelQueries = true;
    await refreshes();
    await waitFor(() => expect(fake.panelQueries).toHaveLength(2));
    await refreshes();
    expect(fake.panelQueries).toHaveLength(2);

    await user.click(screen.getByRole("button", { name: /^Time range: Last 6 hours/ }));
    const dialog = screen.getByRole("dialog", { name: "Time range" });
    await user.click(within(dialog).getByRole("button", { name: "Last 15 minutes" }));
    await waitFor(() => expect(fake.panelQueries).toHaveLength(3));
    const range = fake.panelQueries.at(-1)?.body.timeRange ?? { from: 0, to: 0 };
    expect(range.to - range.from).toBe(15 * 60_000);

    await refreshes();
    expect(fake.panelQueries).toHaveLength(3);
    await pickOption(user, screen.getByRole("combobox", { name: "region" }), "us");
    await waitFor(() => expect(fake.panelQueries).toHaveLength(4));
    expect(fake.panelQueries.at(-1)?.body.variables).toEqual({ region: "us" });

    await refreshes();
    expect(fake.panelQueries).toHaveLength(4);
    await user.click(screen.getByRole("button", { name: "Refresh" }));
    await waitFor(() => expect(fake.panelQueries).toHaveLength(5));
    expect(fake.panelQueries.at(-1)?.body).toMatchObject({ refresh: true });
  });

  it("still refreshes the panels that have answered", async () => {
    const slow = sqlPanel("p-slow", "Slow", "ds-slow");
    const { fake } = setup([slow, sqlPanel("p-fast", "Fast", PG_ID, 8)]);
    const asked = (id: string) => fake.panelQueries.filter((q) => q.panelId === id).length;
    fake.holdPanelQueries = true;
    await waitFor(() => expect(asked("p-slow")).toBe(1));
    await waitFor(() => expect(asked("p-fast")).toBe(1));
    act(() => fake.releasePanel("p-fast"));
    const fast = screen.getByRole("article", { name: "Fast" });
    await waitFor(() => expect(fast.getAttribute("aria-busy")).toBe("false"));
    await refreshes();
    await waitFor(() => expect(asked("p-fast")).toBe(2));
    expect(asked("p-slow")).toBe(1);
  });
});

describe("a request that never answers", () => {
  /** The server says 70 s (`answerWithinSecs` of the fake), refreshes come every 60 s. */
  it("is given up after the server's limit, says so, and the next refresh runs again", async () => {
    const { fake } = setup();
    fake.holdPanelQueries = true;
    await waitFor(() => expect(fake.panelQueries).toHaveLength(1));
    const panel = screen.getByRole("article", { name: "Orders" });
    await refreshes();
    expect(fake.panelQueries).toHaveLength(1);
    expect(panel.getAttribute("aria-busy")).toBe("true");
    await act(() => vi.advanceTimersByTimeAsync(11_000));
    await waitFor(() => expect(panel.getAttribute("aria-busy")).toBe("false"));
    expect(within(panel).getByText(/^The Kalzit server sent no answer/)).toBeTruthy();
    // It is not asked again by itself, only by the next refresh.
    expect(fake.panelQueries).toHaveLength(1);
    await refreshes();
    await waitFor(() => expect(fake.panelQueries).toHaveLength(2));
    act(() => fake.release());
    expect(await within(panel).findByRole("table")).toBeTruthy();
  });

  it("gives its place back, also when such requests hold every place", async () => {
    const lost = Array.from({ length: 5 }, (_, i) =>
      sqlPanel(`p-lost${i}`, `Lost ${i}`, PG_ID, i * 8),
    );
    const { fake } = setup([...lost, sqlPanel("p-last", "Last", PG_ID, 40)]);
    fake.holdPanelQueries = true;
    const asked = () => fake.panelQueries.map((q) => q.panelId);
    await waitFor(() => expect(asked()).toHaveLength(5));
    expect(asked()).not.toContain("p-last");
    await act(() => vi.advanceTimersByTimeAsync(71_000));
    await waitFor(() => expect(asked()).toContain("p-last"));
    act(() => fake.releasePanel("p-last"));
    const last = screen.getByRole("article", { name: "Last" });
    expect(await within(last).findByRole("table")).toBeTruthy();
  });
});

describe("a refresh every few seconds", () => {
  it("says from when the data is with its seconds", async () => {
    const { fake } = setup([sqlPanel("p1", "Orders")], 10);
    const panel = await screen.findByRole("article", { name: "Orders" });
    await within(panel).findByRole("table");
    fake.holdPanelQueries = true;
    await refreshes(10);
    await waitFor(() => expect(fake.panelQueries).toHaveLength(2));
    await refreshes(10);
    expect(await within(panel).findByText(/^As of \d{1,2}:\d{2}:\d{2}/)).toBeTruthy();
  });
});

describe("the refresh button", () => {
  it("turns while the run asked for with it is loading", async () => {
    const { fake, user } = setup();
    const panel = await screen.findByRole("article", { name: "Orders" });
    await within(panel).findByRole("table");
    fake.holdPanelQueries = true;
    const button = screen.getByRole("button", { name: "Refresh" });
    await user.click(button);
    await waitFor(() => expect(button.getAttribute("aria-busy")).toBe("true"));
    act(() => fake.release());
    await waitFor(() => expect(button.getAttribute("aria-busy")).toBeNull());
  });
});

describe("panels of a slow source", () => {
  it("do not hold back those of another source further down", async () => {
    const slow = Array.from({ length: 8 }, (_, i) =>
      sqlPanel(`p-slow${i}`, `Slow ${i}`, "ds-slow", i * 8),
    );
    const { fake } = setup([...slow, sqlPanel("p-fast", "Fast", PG_ID, 64)]);
    fake.holdPanelQueries = true;
    await screen.findByRole("article", { name: "Fast" });
    await waitFor(() => expect(fake.panelQueries.map((q) => q.panelId)).toContain("p-fast"));
    expect(fake.panelQueries.length).toBeLessThan(9);
  });
});
