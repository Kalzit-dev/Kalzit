import { act, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { installFakeServer, TEST_USER } from "../../test/fakeServer";
import { renderApp } from "../../test/renderApp";
import { PG_ID } from "../datasources/test/fakeDatasources";
import { emptyModel, type PanelModel } from "./model";
import { addDashboard, latest } from "./test/fakeDashboards";

/**
 * Playlists, library panels, the copy dialog and the import after something went wrong or came
 * late (docs/quality/ui/bughunt-092.md, DASH-4 to 21, CRAWL-1 and CRAWL-2).
 */

type User = ReturnType<typeof renderApp>["user"];

const panel = (id: string, title: string): PanelModel => ({
  id,
  type: "table",
  title,
  grid: { x: 0, y: 0, w: 12, h: 8 },
  targets: [{ refId: "A", datasourceId: PG_ID, query: { sql: `SELECT * FROM ${id}` } }],
  transformations: [],
  options: {},
  fieldConfig: {},
});

function setup() {
  const server = installFakeServer({
    signedIn: true,
    user: {
      ...TEST_USER,
      isServerAdmin: false,
      orgs: [{ id: "o1", name: "Org", role: "editor" }],
    },
  });
  addDashboard(server.areas.dashboards, "d-main", {
    ...emptyModel("Main"),
    panels: [panel("p1", "Orders")],
  });
  addDashboard(server.areas.dashboards, "d-second", {
    ...emptyModel("Second"),
    panels: [panel("p2", "Stock")],
  });
  return server;
}

const PLAY = "/api/orgs/o1/playlists/pl1/play";

function playlist(server: ReturnType<typeof setup>, ids: string[], extra = {}) {
  server.areas.dashboardFeatures.playlists.push({
    id: "pl1",
    name: "Wall",
    intervalSeconds: 60,
    items: ids.map((dashboardId) => ({ type: "dashboard", dashboardId })),
    version: 1,
    ...extra,
  });
}

describe("a playlist being played", () => {
  it("goes on with its order when reading it again fails", async () => {
    const server = setup();
    playlist(server, ["d-main", "d-second"]);
    const { user } = renderApp("/dashboards/playlists/pl1/play");
    expect(await screen.findByRole("heading", { level: 1, name: "Main" })).toBeTruthy();
    const reads = () => server.calls.filter((call) => call.path === PLAY).length;
    const before = reads();
    const answer = globalThis.fetch;
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input) !== PLAY) return answer(input, init);
      server.calls.push({ method: "GET", path: PLAY, body: undefined });
      return new Response("{}", { status: 500 });
    });
    act(() => {
      window.dispatchEvent(new Event("offline"));
      window.dispatchEvent(new Event("online"));
    });
    await waitFor(() => expect(reads()).toBeGreaterThan(before));
    await act(() => new Promise((resolve) => setTimeout(resolve, 200)));
    expect(screen.queryByText("The playlist could not be loaded")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Next" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Second" })).toBeTruthy();
  });

  it("asks again by itself when it could not be read at all", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const server = setup();
    playlist(server, ["d-main", "d-second"]);
    server.failNext(PLAY, 500, "internal", "GET");
    renderApp("/dashboards/playlists/pl1/play");
    await waitFor(() =>
      expect(screen.getByRole("link", { name: "Back to playlists" })).toBeTruthy(),
    );
    await act(() => vi.advanceTimersByTimeAsync(16_000));
    expect(await screen.findByRole("heading", { level: 1, name: "Main" })).toBeTruthy();
  });

  it("takes the time range chosen for the dashboard shown", async () => {
    const server = setup();
    playlist(server, ["d-main", "d-second"]);
    const { user } = renderApp("/dashboards/playlists/pl1/play");
    await user.click(await screen.findByRole("button", { name: /^Time range: Last 6 hours/ }));
    const picker = screen.getByRole("dialog", { name: "Time range" });
    await user.click(within(picker).getByRole("button", { name: "Last 15 minutes" }));
    expect(
      await screen.findByRole("button", { name: /^Time range: Last 15 minutes/ }),
    ).toBeTruthy();
    // The next dashboard starts with its own.
    await user.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByRole("heading", { level: 1, name: "Second" });
    expect(screen.getByRole("button", { name: /^Time range: Last 6 hours/ })).toBeTruthy();
  });

  it("offers no steps when there is one dashboard", async () => {
    const server = setup();
    playlist(server, ["d-main"]);
    renderApp("/dashboards/playlists/pl1/play");
    expect(await screen.findByText("1 of 1")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Next" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Previous" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Pause" })).toBeNull();
    expect(screen.getByRole("button", { name: "Stop" })).toBeTruthy();
  });
});

describe("the playlist dialog", () => {
  async function newPlaylist(user: User) {
    await user.click(await screen.findByRole("button", { name: "New playlist" }));
    const dialog = screen.getByRole("dialog", { name: "New playlist" });
    await user.type(within(dialog).getByRole("textbox", { name: "Name" }), "Empfang");
    return dialog;
  }

  it("adds a tag with Enter, and one typed and not added when it is saved", async () => {
    const server = setup();
    const { user } = renderApp("/dashboards/playlists");
    const dialog = await newPlaylist(user);
    const tag = within(dialog).getByRole("textbox", { name: "Tag" });
    await user.type(tag, "umsatz{Enter}");
    expect(within(dialog).getByText("Dashboards tagged “umsatz”")).toBeTruthy();
    expect(tag).toHaveProperty("value", "");
    expect(server.areas.dashboardFeatures.playlists).toHaveLength(0);
    await user.type(tag, "lager");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(server.areas.dashboardFeatures.playlists[0]?.items).toEqual([
        { type: "tag", tag: "umsatz" },
        { type: "tag", tag: "lager" },
      ]),
    );
  });

  it("does not save with Enter in the search for dashboards", async () => {
    const server = setup();
    const { user } = renderApp("/dashboards/playlists");
    const dialog = await newPlaylist(user);
    await user.type(within(dialog).getByRole("searchbox"), "Main{Enter}");
    expect(screen.getByRole("dialog", { name: "New playlist" })).toBeTruthy();
    expect(server.areas.dashboardFeatures.playlists).toHaveLength(0);
  });

  it("names an entry whose dashboard is not in the first part of the list", async () => {
    const server = setup();
    playlist(server, ["d-second"], { titles: { "d-second": "Second" } });
    const answer = globalThis.fetch;
    // The list of dashboards has more than it sends, and the entry's is not in it.
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) =>
      /\/dashboards(\?|$)/.test(String(input))
        ? new Response(JSON.stringify({ items: [], nextCursor: "more" }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          })
        : answer(input, init),
    );
    const { user } = renderApp("/dashboards/playlists");
    await user.click(await screen.findByRole("button", { name: "Change “Wall”" }));
    const dialog = screen.getByRole("dialog", { name: "Change playlist" });
    expect(await within(dialog).findByRole("button", { name: "Remove “Second”" })).toBeTruthy();
    expect(within(dialog).queryByText("d-second")).toBeNull();
  });
});

describe("deleting after a delete that failed", () => {
  it("asks about the next playlist without the error of the one before", async () => {
    const server = setup();
    playlist(server, ["d-main"]);
    server.areas.dashboardFeatures.playlists.push({
      id: "pl2",
      name: "Hall",
      intervalSeconds: 60,
      items: [],
      version: 1,
    });
    const { user } = renderApp("/dashboards/playlists");
    const ask = async (name: string) => {
      await user.click(await screen.findByRole("button", { name: `Actions for ${name}` }));
      await user.click(screen.getByRole("menuitem", { name: "Delete" }));
      return within(screen.getByRole("dialog", { name: "Delete playlist?" }));
    };
    server.failNext("/api/orgs/o1/playlists/pl1", 503, "busy", "DELETE");
    const first = await ask("Wall");
    await user.click(first.getByRole("button", { name: "Delete" }));
    expect(await first.findByText(/server is busy/)).toBeTruthy();
    await user.click(first.getByRole("button", { name: "Cancel" }));
    const second = await ask("Hall");
    expect(second.queryByText(/server is busy/)).toBeNull();
  });

  it("asks about the next library panel without the error of the one before", async () => {
    const server = setup();
    for (const [id, name] of [
      ["lib-1", "Revenue"],
      ["lib-2", "Costs"],
    ] as const) {
      const { id: _id, grid: _grid, ...model } = panel("x", name);
      server.areas.dashboardFeatures.libraryPanels.push({
        id,
        folderId: null,
        name,
        model: { ...model, schemaVersion: 2 },
        version: 1,
      });
    }
    const { user } = renderApp("/dashboards/library");
    const ask = async (name: string) => {
      await user.click(await screen.findByRole("button", { name: new RegExp(`Delete.*${name}`) }));
      return within(screen.getByRole("dialog"));
    };
    server.failNext("/api/orgs/o1/library-panels/lib-1", 503, "busy", "DELETE");
    const first = await ask("Revenue");
    await user.click(first.getByRole("button", { name: "Delete" }));
    expect(await first.findByText(/server is busy/)).toBeTruthy();
    await user.click(first.getByRole("button", { name: "Cancel" }));
    const second = await ask("Costs");
    expect(second.queryByText(/server is busy/)).toBeNull();
  });
});

describe("copying a panel to another dashboard", () => {
  it("copies only to a dashboard the search still shows", async () => {
    const server = setup();
    const { user } = renderApp("/dashboards/d-main");
    await user.click(await screen.findByRole("button", { name: "Edit" }));
    const shown = await screen.findByRole("article", { name: "Orders" });
    await user.click(within(shown).getByRole("button", { name: "Panel menu of “Orders”" }));
    await user.click(
      await screen.findByRole("menuitem", { name: "Copy to another dashboard: “Orders”" }),
    );
    const dialog = within(screen.getByRole("dialog", { name: "Copy panel to another dashboard" }));
    await user.click(await dialog.findByRole("radio", { name: "Second" }));
    const search = dialog.getByRole("searchbox");
    await user.type(search, "nowhere");
    await waitFor(() => expect(dialog.queryByRole("radio", { name: "Second" })).toBeNull());
    expect(dialog.getByRole("button", { name: "Copy" })).toHaveProperty("disabled", true);
    await user.type(search, "{Enter}");
    await act(() => new Promise((resolve) => setTimeout(resolve, 100)));
    const second = server.areas.dashboards.dashboards.find((d) => d.id === "d-second");
    expect(second?.versions).toHaveLength(1);
  });
});

describe("the import of a dashboard", () => {
  const SOURCE = { id: "elsewhere-1", kind: "postgres" };
  let server: ReturnType<typeof setup>;
  let shop: { id: string; name: string } | undefined;
  beforeEach(() => {
    server = setup();
    shop = server.areas.datasources.datasources.find((d) => d.id === PG_ID);
  });

  const file = (model: object, name: string | undefined) =>
    JSON.stringify({
      kalzit: "dashboard",
      exportVersion: 1,
      model: { ...emptyModel("Imported"), ...model },
      datasources: [{ ...SOURCE, name }],
    });

  async function check(user: User, text: string) {
    const dialog = within(await screen.findByRole("dialog", { name: "Import dashboard" }));
    await user.click(dialog.getByRole("textbox", { name: "Or paste the JSON" }));
    await user.paste(text);
    await user.click(dialog.getByRole("button", { name: "Check" }));
    return dialog;
  }

  it("keeps a panel on its data source variable and maps what the variable starts with", async () => {
    const { user, location } = renderApp("/dashboards?create=import");
    const dialog = await check(
      user,
      file(
        {
          variables: [
            { name: "ds", type: "datasource", datasourceKind: "postgres", current: SOURCE.id },
          ],
          panels: [
            {
              ...panel("p1", "Orders"),
              targets: [{ refId: "A", datasourceId: "$ds", query: { sql: "SELECT 1" } }],
            },
          ],
        },
        shop?.name,
      ),
    );
    const mapping = await dialog.findByRole("combobox", { name: new RegExp(shop?.name ?? "") });
    expect(mapping).toHaveProperty("value", PG_ID);
    expect(dialog.queryByText("$ds")).toBeNull();
    await user.click(dialog.getByRole("button", { name: "Import" }));
    await waitFor(() => expect(location().pathname).toMatch(/^\/dashboards\/dash-new-/));
    const created = server.areas.dashboards.dashboards.at(-1);
    const model = created === undefined ? undefined : latest(created).model;
    expect(model?.panels[0]?.targets[0]?.datasourceId).toBe("$ds");
    expect(model?.variables[0]?.current).toBe(PG_ID);
  });

  it("proposes the data source once the list of them is there", async () => {
    const answer = globalThis.fetch;
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      if (/\/datasources(\?|$)/.test(String(input))) await held;
      return answer(input, init);
    });
    const { user } = renderApp("/dashboards?create=import");
    const source = { refId: "A", datasourceId: SOURCE.id, query: { sql: "SELECT 1" } };
    const dialog = await check(
      user,
      file({ panels: [{ ...panel("p1", "Orders"), targets: [source] }] }, shop?.name),
    );
    const mapping = await dialog.findByRole("combobox", { name: new RegExp(shop?.name ?? "") });
    expect(mapping).toHaveProperty("value", "");
    release();
    await waitFor(() => expect(mapping).toHaveProperty("value", PG_ID));
  });

  it("stays in the way until the imported dashboard opens", async () => {
    const { user, location } = renderApp("/dashboards?create=import");
    const list = await screen.findByRole("heading", { level: 1, name: "Dashboards" });
    const dialog = await check(user, file({}, undefined));
    const confirm = await dialog.findByRole("button", { name: "Import" });
    // Whether the dialog ever went while the list was still there to be clicked.
    let gone = false;
    const watch = new MutationObserver(() => {
      if (list.isConnected && !confirm.isConnected) gone = true;
    });
    watch.observe(document.body, { childList: true, subtree: true });
    onTestFinished(() => watch.disconnect());
    await user.click(confirm);
    await waitFor(() => expect(location().pathname).toMatch(/^\/dashboards\/dash-new-/));
    expect(gone).toBe(false);
  });
});
