import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { QueryRequest } from "../../api/generated/shapes";
import { resetActiveTip } from "../../help/tips";
import { signOutDrafts } from "../../lib/draftStorage";
import { dismissToast } from "../../lib/toasts";
import { installFakeServer, TEST_PASSWORD, TEST_USER } from "../../test/fakeServer";
import { renderApp } from "../../test/renderApp";
import { pickOption } from "../../test/select";
import { catalogOption, openCatalog } from "../../test/stepCatalog";
import { addAnalysis, newestOf, saveElsewhere } from "../analyses/test/fakeAnalyses";
import { emptyModel } from "../dashboards/model";
import { addDashboard, latest } from "../dashboards/test/fakeDashboards";
import { DATASOURCES_KEY } from "../datasources/api";
import { addMongoSource, MONGO_ID, PG_ID } from "../datasources/test/fakeDatasources";
import { type KeptExplore, keepExplore, readExplore } from "./keptExplore";

/** What the editor and the result hold in Explore: what keeps them, and what they are named. */

const OWNER = { userId: TEST_USER.id, orgId: "o1" };
/** A second PostgreSQL source. */
const ARCHIVE_ID = "ds-archive";

afterEach(() => {
  act(() => dismissToast());
  resetActiveTip();
  sessionStorage.clear();
});

function setup() {
  const server = installFakeServer({
    signedIn: true,
    user: { ...TEST_USER, isServerAdmin: false, orgs: [{ id: "o1", name: "Org", role: "editor" }] },
  });
  const { datasources, schemas } = server.areas.datasources;
  const sales = datasources.find((d) => d.id === PG_ID);
  const tables = schemas[PG_ID];
  if (sales === undefined || tables === undefined) throw new Error("no source to copy");
  datasources.push({ ...sales, id: ARCHIVE_ID, name: "Archive DB" });
  schemas[ARCHIVE_ID] = tables;
  return server;
}

type Server = ReturnType<typeof setup>;

const editor = () => screen.findByRole<HTMLTextAreaElement>("textbox", { name: "Query" });
async function write(sql: string) {
  fireEvent.change(await editor(), { target: { value: sql } });
}
async function expectQuery(sql: string) {
  await waitFor(async () => expect((await editor()).value).toBe(sql));
}
const pickSource = async (user: ReturnType<typeof renderApp>["user"], id: string) =>
  pickOption(user, await screen.findByRole("combobox", { name: "Data source" }), id);

const orders = (server: Server, sql = "SELECT * FROM customers") =>
  addAnalysis(server.areas.analyses, {
    title: "Orders by day",
    datasourceId: PG_ID,
    query: { sql },
  });

describe("the source of a result", () => {
  async function ranThenSwitched() {
    const server = setup();
    const opened = renderApp(`/explore?source=${PG_ID}`);
    await write("SELECT * FROM customers");
    await opened.user.click(screen.getByRole("button", { name: "Run query" }));
    await screen.findByText("Grace");
    await pickSource(opened.user, ARCHIVE_ID);
    expect(screen.getByText("Grace")).toBeTruthy();
    return { server, ...opened };
  }

  it("names the panel made from it, whatever source was chosen since", async () => {
    const { server, user, location } = await ranThenSwitched();
    const ops = addDashboard(server.areas.dashboards, "d-ops", emptyModel("Operations"));
    await user.click(screen.getByRole("button", { name: "Add to dashboard…" }));
    const dialog = screen.getByRole("dialog", { name: "Add to dashboard" });
    await pickOption(
      user,
      await within(dialog).findByRole("combobox", { name: "Dashboard" }),
      "d-ops",
    );
    await user.click(within(dialog).getByRole("button", { name: "Add panel" }));
    await waitFor(() => expect(location().pathname).toBe("/dashboards/d-ops"));
    const panel = latest(ops).model.panels[0];
    expect(panel?.targets[0]?.datasourceId).toBe(PG_ID);
    expect(panel?.title).toBe("Sales DB");
  });

  it("names the file exported from it", async () => {
    const { server, user } = await ranThenSwitched();
    await user.click(screen.getByRole("button", { name: "Export…" }));
    const dialog = screen.getByRole("dialog", { name: "Export data" });
    await user.click(within(dialog).getByRole("button", { name: "Export" }));
    await waitFor(() =>
      expect(server.calls.find((call) => call.path.endsWith("/export"))?.body).toMatchObject({
        title: "Sales DB",
      }),
    );
  });

  it("offers no query made from it for another source", async () => {
    const server = setup();
    const stored = orders(server, "SELECT name, score FROM customers");
    newestOf(stored).model.steps = [
      {
        id: "s1",
        type: "group",
        frame: "A",
        by: ["name"],
        aggregations: [{ field: "score", op: "sum" }],
      },
    ];
    const { user } = renderApp(`/explore?analysis=${stored.id}`);
    const offer = { name: "Use this query instead of the step" };
    expect(await screen.findByRole("button", offer)).toBeTruthy();
    await pickSource(user, ARCHIVE_ID);
    await write("SELECT name, score FROM archive");
    expect(screen.queryByRole("button", offer)).toBeNull();
  });
});

describe("a link to a saved analysis", () => {
  async function shared(timeRange: unknown, pick: string | null) {
    const server = setup();
    const stored = orders(server);
    newestOf(stored).model.timeRange = timeRange;
    const { user } = renderApp(`/explore?analysis=${stored.id}`);
    await screen.findByText("Grace");
    if (pick !== null) {
      await user.click(screen.getByRole("button", { name: /^Time range: / }));
      const picker = screen.getByRole("dialog", { name: "Time range" });
      await user.click(within(picker).getByRole("button", { name: pick }));
      await screen.findByRole("button", { name: `Time range: ${pick}` });
      await screen.findByText("Grace");
    }
    await user.click(screen.getByRole("button", { name: "Copy link" }));
    await screen.findByText(/^Link copied\./);
    return new URL(await navigator.clipboard.readText()).searchParams;
  }

  it("carries the range on screen where the analysis keeps none", async () => {
    const link = await shared(null, "Last 7 days");
    expect(link.has("share")).toBe(true);
  });

  it("is the short one where it opens the same for everyone", async () => {
    const link = await shared(null, null);
    expect(link.has("analysis")).toBe(true);
  });
});

describe("an analysis from the address", () => {
  it("opens as it is stored now, not as it was seen before", async () => {
    const server = setup();
    const stored = orders(server);
    const { app } = renderApp(`/explore?analysis=${stored.id}`);
    await expectQuery("SELECT * FROM customers");
    await act(() => app.router.navigate({ to: "/explore/saved" }));
    await screen.findByRole("table");
    saveElsewhere(stored, (model) => ({
      ...model,
      targets: [{ refId: "A", datasourceId: PG_ID, query: { sql: "SELECT name FROM customers" } }],
    }));
    const runs = server.areas.datasources.queries.length + server.areas.analyses.runs.length;
    await act(() => app.router.navigate({ to: "/explore", search: { analysis: stored.id } }));
    await screen.findByRole("heading", { level: 1, name: "Orders by day" });
    await expectQuery("SELECT name FROM customers");
    await screen.findByText("Grace");
    const sent = server.areas.datasources.queries.slice(runs) as unknown as QueryRequest[];
    for (const request of sent) {
      expect(request.queries[0]?.query).toEqual({ sql: "SELECT name FROM customers" });
    }
  });

  it("is refused only as long as it is in the address", async () => {
    const server = setup();
    const gone = addAnalysis(server.areas.analyses, {
      title: "Gone",
      datasourceId: "ds-gone",
      query: { sql: "SELECT 1" },
    });
    const { app, user } = renderApp(`/explore?analysis=${gone.id}`);
    expect(await screen.findByText(/^This analysis cannot be opened here/)).toBeTruthy();
    await act(() => app.router.navigate({ to: "/explore" }));
    await waitFor(() => expect(screen.queryByText(/^This analysis cannot be opened/)).toBeNull());
    await write("SELECT * FROM customers");
    await user.click(screen.getByRole("button", { name: "Run query" }));
    expect(await screen.findByText("Grace")).toBeTruthy();
  });
});

describe("a query from the history", () => {
  it("can be undone when it replaced another one", async () => {
    const server = setup();
    server.areas.exploreHistory.entries = [
      {
        id: "e1",
        datasourceId: PG_ID,
        datasourceName: "Sales DB",
        datasourceKind: "postgres",
        query: { sql: "SELECT 1 FROM orders" },
        shape: "frame",
        rowCount: 1,
        durationMs: 5,
        createdAt: Date.now(),
      },
    ];
    const { user } = renderApp(`/explore?source=${PG_ID}`);
    await write("SELECT long, draft FROM orders");
    await pickSource(user, ARCHIVE_ID);
    await user.click(screen.getByRole("button", { name: "History" }));
    await user.click(await screen.findByRole("button", { name: /^Load into the editor: / }));
    await expectQuery("SELECT 1 FROM orders");
    await user.click(await screen.findByRole("button", { name: "Undo" }));
    // Back at the source chosen before, and the draft is at its own again.
    expect(screen.getByRole("combobox", { name: "Data source" }).textContent).toContain(
      "Archive DB",
    );
    await pickSource(user, PG_ID);
    await expectQuery("SELECT long, draft FROM orders");
  });
});

describe("a query written for another source than the one shown", () => {
  it("can be put back when an analysis takes its place", async () => {
    const server = setup();
    const stored = orders(server);
    const { app, user, location } = renderApp(`/explore?source=${PG_ID}`);
    await write("SELECT long, draft FROM orders");
    await pickSource(user, ARCHIVE_ID);
    await act(() => app.router.navigate({ to: "/explore", search: { analysis: stored.id } }));
    await expectQuery("SELECT * FROM customers");
    await user.click(await screen.findByRole("button", { name: "Undo" }));
    await waitFor(() =>
      expect(screen.queryByRole("heading", { level: 1, name: "Orders by day" })).toBeNull(),
    );
    expect(location().search).toEqual({});
    expect(screen.getByRole("combobox", { name: "Data source" }).textContent).toContain(
      "Archive DB",
    );
    await pickSource(user, PG_ID);
    await expectQuery("SELECT long, draft FROM orders");
  });

  it("is not mentioned where it is the one of an analysis", async () => {
    const server = setup();
    const first = orders(server);
    const { app } = renderApp(`/explore?analysis=${first.id}`);
    await expectQuery("SELECT * FROM customers");
    const second = addAnalysis(server.areas.analyses, {
      title: "Archive",
      datasourceId: ARCHIVE_ID,
      query: { sql: "SELECT 2 FROM customers" },
    });
    const third = orders(server, "SELECT 3 FROM customers");
    for (const [id, sql] of [
      [second.id, "SELECT 2 FROM customers"],
      [third.id, "SELECT 3 FROM customers"],
    ] as const) {
      await act(() => app.router.navigate({ to: "/explore", search: { analysis: id } }));
      await expectQuery(sql);
    }
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
  });
});

describe("a dashboard to add to", () => {
  it("is asked for again once a search left the chosen one out", async () => {
    const server = setup();
    const ops = addDashboard(server.areas.dashboards, "d-ops", emptyModel("Operations"));
    addDashboard(server.areas.dashboards, "d-sales", emptyModel("Sales"));
    const { user } = renderApp(`/explore?source=${PG_ID}`);
    await write("SELECT * FROM customers");
    await user.click(screen.getByRole("button", { name: "Run query" }));
    await screen.findByText("Grace");
    await user.click(screen.getByRole("button", { name: "Add to dashboard…" }));
    const dialog = screen.getByRole("dialog", { name: "Add to dashboard" });
    const choice = await within(dialog).findByRole("combobox", { name: "Dashboard" });
    await pickOption(user, choice, "d-ops");
    await user.type(within(dialog).getByRole("searchbox"), "Sales");
    await waitFor(() => expect(choice.textContent).not.toContain("Operations"));
    await user.click(within(dialog).getByRole("button", { name: "Add panel" }));
    expect(await within(dialog).findByText("Choose a dashboard.")).toBeTruthy();
    expect(latest(ops).model.panels).toEqual([]);
  });
});

describe("the list of data sources", () => {
  it("keeps the page and its query when it cannot be read again", async () => {
    setup();
    const { app } = renderApp(`/explore?source=${PG_ID}`);
    await write("SELECT typed FROM customers");
    const fakeFetch = globalThis.fetch;
    const refused = vi.fn();
    vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => {
      if (/\/datasources(\?|$)/.test(String(input))) {
        refused();
        return Promise.resolve(new Response("{}", { status: 500 }));
      }
      return fakeFetch(input, init);
    });
    await act(() => app.queryClient.invalidateQueries({ queryKey: [DATASOURCES_KEY] }));
    await waitFor(() => expect(refused).toHaveBeenCalled());
    await waitFor(() => expect(app.queryClient.isFetching()).toBe(0));
    await expectQuery("SELECT typed FROM customers");
  });
});

describe("a session that ends while a query is written", () => {
  const DRAFT = "SELECT name, half_an_hour FROM customers";

  async function signIn(user: ReturnType<typeof renderApp>["user"]) {
    await user.click(await screen.findByLabelText("Email address"));
    await user.paste(TEST_USER.email);
    await user.click(screen.getByLabelText("Password"));
    await user.paste(TEST_PASSWORD);
    await user.click(screen.getByRole("button", { name: "Sign in" }));
  }

  async function end(server: Server, user: ReturnType<typeof renderApp>["user"]) {
    server.state.signedIn = false;
    await user.click(screen.getByRole("button", { name: "Run query" }));
    // No question on the way: the work is kept.
    await screen.findByText("Your session has expired.");
    expect(screen.queryByRole("dialog")).toBeNull();
  }

  async function ended(path: string, server: Server) {
    const opened = renderApp(path);
    await opened.user.click(await editor());
    await write(DRAFT);
    await end(server, opened.user);
    return opened;
  }

  it("keeps the changes to an analysis, as changes", async () => {
    const server = setup();
    const stored = orders(server);
    renderApp("/explore").view.unmount();
    const { user } = await ended(`/explore?analysis=${stored.id}`, server);
    await signIn(user);
    await expectQuery(DRAFT);
    expect(screen.getByRole("heading", { level: 1, name: "Orders by day" })).toBeTruthy();
    expect(screen.getByText("Changed")).toBeTruthy();
    // In the editor now: nothing is left to come back a second time.
    expect(readExplore(OWNER, stored.id)).toBeNull();
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(newestOf(stored).model.targets).toMatchObject([{ query: { sql: DRAFT } }]),
    );
  });

  it("keeps a query that is no analysis yet", async () => {
    const server = setup();
    const { user } = await ended(`/explore?source=${ARCHIVE_ID}`, server);
    await signIn(user);
    await expectQuery(DRAFT);
    expect(screen.getByRole("combobox", { name: "Data source" }).textContent).toContain(
      "Archive DB",
    );
    await waitFor(() => expect(readExplore(OWNER, undefined)).toBeNull());
  });

  it("keeps the steps and the range of a query that ran", async () => {
    const server = setup();
    const { app, user } = renderApp(`/explore?source=${PG_ID}`);
    await write("SELECT * FROM customers");
    await user.click(screen.getByRole("button", { name: "Run query" }));
    await screen.findByText("Grace");
    await user.click(catalogOption(await openCatalog(user), "Limit"));
    await screen.findByRole("listitem", { name: "Step 1" });
    await user.click(screen.getByRole("button", { name: /^Time range: / }));
    const picker = screen.getByRole("dialog", { name: "Time range" });
    await user.click(within(picker).getByRole("button", { name: "Last 7 days" }));
    await screen.findByRole("button", { name: "Time range: Last 7 days" });
    await waitFor(() => expect(app.queryClient.isFetching()).toBe(0));
    // Noticed by a request of its own: a run would count as one that gave no result.
    server.state.signedIn = false;
    await act(() => app.queryClient.invalidateQueries({ queryKey: [DATASOURCES_KEY] }));
    await screen.findByText("Your session has expired.");
    await signIn(user);
    await expectQuery("SELECT * FROM customers");
    expect(await screen.findByRole("listitem", { name: "Step 1" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Time range: Last 7 days" })).toBeTruthy();
  });

  const HALF = '{"$match": {"status": ';
  const stage = () => screen.findByLabelText<HTMLTextAreaElement>("Stage 1");

  async function halfWritten() {
    const server = setup();
    addMongoSource(server.areas.datasources);
    const opened = renderApp(`/explore?source=${MONGO_ID}`);
    fireEvent.change(await screen.findByLabelText("Collection"), { target: { value: "orders" } });
    await opened.user.click(screen.getByText("Add stage"));
    fireEvent.change(await stage(), { target: { value: HALF } });
    return { server, ...opened };
  }

  it("asks when the browser cannot keep it, and the question stays", async () => {
    const server = setup();
    const { app, user, location } = renderApp(`/explore?source=${PG_ID}`);
    await write(DRAFT);
    const full = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    server.state.signedIn = false;
    await user.click(screen.getByRole("button", { name: "Run query" }));
    await screen.findByRole("dialog", { name: "Discard the changes?" });
    await waitFor(() => expect(app.queryClient.isFetching()).toBe(0));
    const question = screen.getByRole("dialog", { name: "Discard the changes?" });
    await user.click(within(question).getByRole("button", { name: "Stay" }));
    expect(location().pathname).toBe("/explore");
    await expectQuery(DRAFT);
    // Gone to sign in after all: the page's memory held it.
    await user.click(screen.getByRole("button", { name: "Run query" }));
    const again = await screen.findByRole("dialog", { name: "Discard the changes?" });
    await user.click(within(again).getByRole("button", { name: "Discard" }));
    await signIn(user);
    await expectQuery(DRAFT);
    full.mockRestore();
    signOutDrafts(undefined);
  });

  it("keeps a stage that is only half written, as it is", async () => {
    const { server, user } = await halfWritten();
    await end(server, user);
    await signIn(user);
    expect((await stage()).value).toBe(HALF);
    expect(screen.getByText(/Until it is fixed, the last valid version runs\./)).toBeTruthy();
  });

  it("keeps a stage that is switched off", async () => {
    const { server, user } = await halfWritten();
    await user.click(screen.getByLabelText("Run this stage"));
    await end(server, user);
    await signIn(user);
    expect((await stage()).value).toBe(HALF);
    expect(screen.getByLabelText<HTMLInputElement>("Run this stage").checked).toBe(false);
  });

  it("asks before an analysis replaces a half-written text", async () => {
    const { server, app } = await halfWritten();
    const stored = orders(server);
    act(() => void app.router.navigate({ to: "/explore", search: { analysis: stored.id } }));
    expect(await screen.findByRole("dialog", { name: "Discard the changes?" })).toBeTruthy();
  });

  const WORK: KeptExplore = {
    saved: null,
    source: "ds-gone",
    query: { sql: DRAFT },
    texts: {},
    range: { from: "now-7d", to: "now" },
    steps: [{ id: "s1", type: "limit", frame: "A", count: 3 }],
    panelType: null,
    viewLook: null,
  };
  const lost = () => screen.findByText(/^Your query from before you signed in cannot come back/);

  it("says once that a query cannot come back without its source, and applies none of it", async () => {
    setup();
    keepExplore(OWNER, undefined, WORK);
    const first = renderApp("/explore");
    await expectQuery("");
    expect(await lost()).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Time range: Last 7 days" })).toBeNull();
    expect(screen.queryByRole("listitem", { name: "Step 1" })).toBeNull();
    expect(readExplore(OWNER, undefined)).toBeNull();
    first.view.unmount();
    act(() => dismissToast());
    renderApp("/explore");
    await expectQuery("");
    expect(screen.queryByText(/^Your query from before you signed in/)).toBeNull();
  });

  it("opens an analysis as stored when the changes to it were for a source that is gone", async () => {
    const server = setup();
    const stored = orders(server);
    const { user } = await ended(`/explore?analysis=${stored.id}`, server);
    const kept = readExplore(OWNER, stored.id);
    if (kept === null) throw new Error("nothing was kept");
    keepExplore(OWNER, stored.id, { ...kept, source: "ds-gone" });
    await signIn(user);
    await expectQuery("SELECT * FROM customers");
    expect(await lost()).toBeTruthy();
    expect(readExplore(OWNER, stored.id)).toBeNull();
  });

  it("names a newer version saved meanwhile instead of overwriting it", async () => {
    const server = setup();
    const stored = orders(server);
    const { user } = await ended(`/explore?analysis=${stored.id}`, server);
    saveElsewhere(stored, (model) => ({ ...model, visualization: { type: "barchart" } }));
    await signIn(user);
    await expectQuery(DRAFT);
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("dialog")).toBeTruthy();
    expect(newestOf(stored).version).toBe(2);
  });

  it("gives it to nobody else", async () => {
    const server = setup();
    const stored = orders(server);
    const { user } = await ended(`/explore?analysis=${stored.id}`, server);
    server.state.user = { ...server.state.user, id: "u2", name: "Someone else" };
    await signIn(user);
    await expectQuery("SELECT * FROM customers");
    expect(readExplore(OWNER, stored.id)).toBeNull();
  });

  it("reads nothing that has another form", () => {
    keepExplore(OWNER, "an-other", {
      saved: null,
      source: PG_ID,
      query: { sql: DRAFT },
      texts: {},
      range: { from: "now-1h", to: "now" },
      steps: [],
      panelType: null,
      viewLook: null,
    });
    // Work on an analysis needs that analysis with it.
    expect(readExplore(OWNER, "an-other")).toBeNull();
    sessionStorage.setItem(
      `kalzit.draft.${OWNER.userId}.o1.explore:new`,
      JSON.stringify({ ...OWNER, at: Date.now(), source: 7 }),
    );
    expect(readExplore(OWNER, undefined)).toBeNull();
  });
});
