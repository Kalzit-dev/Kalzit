import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { overrideSwitch } from "../../lib/switches";
import { installFakeServer, TEST_USER } from "../../test/fakeServer";
import { renderApp } from "../../test/renderApp";
import { aiEvents } from "../ai/test/fakeAiAdmin";
import { addAnalysis } from "../analyses/test/fakeAnalyses";
import { addFolder } from "../dashboards/test/fakeDashboards";
import { PG_ID, PROM_ID } from "../datasources/test/fakeDatasources";
import { WorkBar, type WorkBarProps } from "./WorkBar";

/** Every trail the page drew, however short it stood. */
const drawn = vi.hoisted(() => ({ trails: [] as string[] }));

vi.mock("../../components/Breadcrumbs", async (original) => {
  const real = await original<typeof import("../../components/Breadcrumbs")>();
  return {
    ...real,
    Breadcrumbs: (props: Parameters<typeof real.Breadcrumbs>[0]) => {
      drawn.trails.push(props.crumbs.map((crumb) => crumb.label).join(" / "));
      return createElement(real.Breadcrumbs, props);
    },
  };
});

/** The new frame of Explore (board Explore091, frames 2, 3, 11 and 12), behind its switch. */

function setup() {
  return installFakeServer({
    signedIn: true,
    user: { ...TEST_USER, isServerAdmin: false, orgs: [{ id: "o1", name: "Org", role: "editor" }] },
  });
}

const bar = () => screen.findByRole("group", { name: "Query" });
const trail = () => screen.getByRole("navigation", { name: "Breadcrumbs" });
const levels = () =>
  within(trail())
    .getAllByRole("listitem")
    .map((item) => item.textContent);

afterEach(() => window.localStorage.clear());

describe("Explore with the switch off", () => {
  it("is the page as it was", async () => {
    setup();
    renderApp("/explore");
    const heading = await screen.findByRole("heading", { level: 1, name: "Explore" });
    expect(heading.className).toBe("");
    expect(await screen.findByRole("button", { name: "Share" })).toBeTruthy();
    expect(screen.queryByRole("group", { name: "Query" })).toBeNull();
    expect(document.querySelector(".explore__toolbar")).not.toBeNull();
  });
});

describe("Explore with the switch on", () => {
  beforeEach(() => overrideSwitch("explore_091", true));

  it("names the page in the trail, with its heading for screen readers only", async () => {
    setup();
    renderApp("/explore");
    await bar();
    expect(levels()).toEqual(["Explore", "Untitled query"]);
    const headings = screen.getAllByRole("heading", { level: 1 });
    expect(headings.map((one) => [one.textContent, one.className])).toEqual([
      ["Explore", "visually-hidden"],
    ]);
    expect(document.querySelector(".explore__toolbar")).toBeNull();
  });

  it("shows where a saved analysis lies, and Changed once it differs", async () => {
    const server = setup();
    addFolder(server.areas.dashboards, "f1", "Operations");
    addFolder(server.areas.dashboards, "f2", "Halls", { parentId: "f1" });
    const stored = addAnalysis(server.areas.analyses, {
      title: "Orders by day",
      datasourceId: PG_ID,
      query: { sql: "SELECT * FROM customers" },
      folderId: "f2",
    });
    const { user } = renderApp(`/explore?analysis=${stored.id}`);
    expect(
      await screen.findByRole("heading", { level: 1, name: "Orders by day" }),
    ).toHaveProperty("className", "visually-hidden");
    await waitFor(() =>
      expect(levels()).toEqual(["Explore", "Saved", "Operations", "Halls", "Orders by day"]),
    );
    const href = (name: string) =>
      within(trail()).getByRole("link", { name }).getAttribute("href");
    expect(href("Saved")).toBe("/explore/saved");
    expect(href("Halls")).toBe("/explore/saved?folder=f2");

    fireEvent.change(await screen.findByRole("textbox", { name: "Query" }), {
      target: { value: "SELECT name FROM customers" },
    });
    const mark = await within(trail()).findByText("Changed");
    expect(mark.title).toMatch(/^Unsaved changes · Saved /);
    // Save's menu says when it was saved, and has the same six entries as before.
    await user.click(screen.getByRole("button", { name: "More save options" }));
    const menu = screen.getByRole("menu", { name: "More save options" });
    expect(menu.textContent).toMatch(/^Saved /);
    expect(within(menu).getAllByRole("menuitem")).toHaveLength(6);
    await user.keyboard("{Escape}");
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(within(trail()).queryByText("Changed")).toBeNull());
  });

  it("never calls a saved analysis untitled while it opens", async () => {
    const server = setup();
    const stored = addAnalysis(server.areas.analyses, {
      title: "Orders by day",
      datasourceId: PG_ID,
      query: { sql: "SELECT * FROM customers" },
    });
    drawn.trails.length = 0;
    renderApp(`/explore?analysis=${stored.id}`);
    await screen.findByRole("heading", { level: 1, name: "Orders by day" });
    expect(drawn.trails.at(-1)).toBe("Explore / Saved / Orders by day");
    expect(drawn.trails.filter((shown) => shown.includes("Untitled"))).toEqual([]);
  });

  it("runs, and opens the history and the cheat sheet from the bar", async () => {
    setup();
    const { user } = renderApp("/explore");
    const tools = within(await bar());
    expect(tools.getByRole("button", { name: "Run query" })).toHaveProperty("disabled", true);
    fireEvent.change(await screen.findByRole("textbox", { name: "Query" }), {
      target: { value: "SELECT * FROM customers" },
    });
    await user.click(tools.getByRole("button", { name: "Run query" }));
    expect(await screen.findByText("Grace")).toBeTruthy();
    for (const name of ["History", "Cheat sheet"]) {
      await user.click(tools.getByRole("button", { name }));
      expect(tools.getByRole("button", { name, pressed: true })).toBeTruthy();
    }
  });
});

const AI = {
  enabled: true,
  usable: true,
  orgProvidersAllowed: true,
  noticeAcknowledged: true,
  provider: {
    id: "p1",
    name: "Local",
    kind: "openai",
    model: "model-1",
    host: "llm.example",
    scope: "server",
    endpoint: "llm.example:11434",
    leavesNetwork: false,
    leavesNetworkEstimated: true,
    usable: true,
    noticeAcknowledged: true,
  },
  usage: {
    requests: 3,
    tokens: 500,
    requestsLimit: 200,
    tokensLimit: 0,
    orgTokensMonth: 0,
    orgTokensMonthLimit: 0,
  },
  maxRowsToModel: 200,
};

describe("the editor in its frame", () => {
  beforeEach(() => overrideSwitch("explore_091", true));
  afterEach(() => vi.restoreAllMocks());

  const frame = () => document.querySelector(".editor-frame") as HTMLElement;
  const editor = () => screen.findByRole("textbox", { name: "Query" });
  const write = async (sql: string) => fireEvent.change(await editor(), { target: { value: sql } });

  it("has a foot with macros and help, and no head without AI", async () => {
    setup();
    const { user } = renderApp("/explore");
    await editor();
    expect(frame().querySelector(".editor-frame__head")).toBeNull();
    expect(within(frame()).getByText("Read-only")).toBeTruthy();
    expect(document.querySelector(".query-editor > .field__hint")).toBeNull();
    expect((await editor()).getAttribute("placeholder")).toBe("Write a query…");
    await user.click(within(frame()).getByRole("button", { name: "Macros" }));
    expect(screen.getByRole("dialog", { name: "Macros" }).textContent).toMatch(/or of Explore/);
  });

  it("says before the first run where the result will be", async () => {
    setup();
    renderApp("/explore");
    await write("SELECT 1");
    expect(await screen.findByRole("region", { name: "No result yet" })).toBeTruthy();
    expect(document.querySelector(".explore__hint")).toBeNull();
  });

  it("keeps its height while a press that takes the focus lasts", async () => {
    setup();
    renderApp("/explore");
    const text = await editor();
    const writing = () => frame().querySelector(".query-editor__text--writing") !== null;
    const run = screen.getByRole("button", { name: "History" });
    act(() => text.focus());
    await waitFor(() => expect(writing()).toBe(true));
    fireEvent.pointerDown(run);
    act(() => run.focus());
    expect(writing()).toBe(true);
    fireEvent.pointerUp(run);
    await waitFor(() => expect(writing()).toBe(false));
    // By keyboard at once, and not at all inside the frame.
    act(() => text.focus());
    await waitFor(() => expect(writing()).toBe(true));
    act(() => within(frame()).getByRole("button", { name: "Macros" }).focus());
    expect(writing()).toBe(true);
    act(() => run.focus());
    await waitFor(() => expect(writing()).toBe(false));
  });

  it("grows only once the press that brings the focus is over, also by touch", async () => {
    setup();
    renderApp("/explore");
    const text = await editor();
    const writing = () => frame().querySelector(".query-editor__text--writing") !== null;
    const settled = () => act(() => new Promise((done) => setTimeout(done, 5)));
    fireEvent.pointerDown(text);
    act(() => text.focus());
    await settled();
    expect(writing()).toBe(false);
    fireEvent.pointerUp(text);
    await waitFor(() => expect(writing()).toBe(true));
    // By touch the focus moves between the mouse events that follow the finger's release.
    const history = screen.getByRole("button", { name: "History" });
    fireEvent.pointerDown(history);
    fireEvent.pointerUp(history);
    await settled();
    expect(writing()).toBe(true);
    fireEvent.mouseDown(history);
    act(() => history.focus());
    await settled();
    expect(writing()).toBe(true);
    fireEvent.mouseUp(history);
    await waitFor(() => expect(writing()).toBe(false));
  });

  it("does not wait for the release of another button than the first", async () => {
    setup();
    renderApp("/explore");
    const text = await editor();
    fireEvent.mouseDown(text, { button: 2 });
    act(() => text.focus());
    await waitFor(() =>
      expect(frame().querySelector(".query-editor__text--writing")).not.toBeNull(),
    );
  });

  it("keeps its height while another window is in front", async () => {
    setup();
    renderApp("/explore");
    const text = await editor();
    const writing = () => frame().querySelector(".query-editor__text--writing") !== null;
    act(() => text.focus());
    await waitFor(() => expect(writing()).toBe(true));
    // The browser says the focus left, and the document still has it on the editor.
    fireEvent.focusOut(text);
    fireEvent.blur(window);
    expect(document.activeElement).toBe(text);
    expect(writing()).toBe(true);
  });

  it("explains and drafts inside the frame, and gives the focus back", async () => {
    const server = setup();
    server.areas.aiAdmin.status = AI;
    const { user } = renderApp("/explore");
    await write("SELECT 1");
    const box = within(frame());
    server.areas.aiAdmin.callAnswer = { events: aiEvents("It returns one row.") };
    await user.click(await box.findByRole("button", { name: "Explain" }));
    const explanation = await box.findByRole("region", { name: "Explanation" });
    await user.click(await within(explanation).findByRole("button", { name: "Close" }));
    expect(box.queryByRole("region", { name: "Explanation" })).toBeNull();
    expect(document.activeElement).toBe(box.getByRole("button", { name: "Explain" }));

    server.areas.aiAdmin.callAnswer = {
      events: aiEvents(
        "SELECT 2",
        { schema: false },
        { draft: { sql: "SELECT 2" }, draftText: "SELECT 2" },
      ),
    };
    await user.click(box.getByRole("button", { name: "Draft" }));
    expect(box.getByRole("button", { name: "Draft", pressed: true })).toBeTruthy();
    const request = box.getByRole("textbox", { name: "What should the query return?" });
    await user.type(request, "Two");
    await user.click(box.getByRole("button", { name: "Write draft" }));
    const draft = await box.findByRole("region", { name: "Draft" });
    const apply = await within(draft).findByRole("button", { name: "Apply" });
    expect(apply.className).toContain("button--secondary");
    await user.click(apply);
    const text = (await editor()) as HTMLTextAreaElement;
    await waitFor(() => expect(text.value).toBe("SELECT 2"));
    expect(box.queryByRole("textbox", { name: "What should the query return?" })).toBeNull();
    expect(document.activeElement).toBe(box.getByRole("button", { name: "Draft" }));
  });

  it("folds a long answer behind Show more", async () => {
    const server = setup();
    server.areas.aiAdmin.status = AI;
    server.areas.aiAdmin.callAnswer = { events: aiEvents("It returns one row.") };
    // Without layout every box is 0 px high; this makes each hold more than it shows.
    vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockReturnValue(500);
    const { user } = renderApp("/explore");
    await write("SELECT 1");
    await user.click(await within(frame()).findByRole("button", { name: "Explain" }));
    const more = await within(frame()).findByRole("button", { name: "Show more" });
    const answer = document.getElementById(more.getAttribute("aria-controls") ?? "");
    expect(answer?.className).toContain("ai-answer__clamp");
    await user.click(more);
    const less = within(frame()).getByRole("button", { name: "Show less", expanded: true });
    expect(answer?.className).toBe("");
    await user.click(less);
    expect(answer?.className).toContain("ai-answer__clamp");
  });

  it("says in the frame why both are blocked at the limit", async () => {
    const server = setup();
    server.areas.aiAdmin.status = { ...AI, usage: { ...AI.usage, requests: 200 } };
    renderApp("/explore");
    await write("SELECT 1");
    const box = within(frame());
    for (const name of ["Explain", "Draft"]) {
      const button = await box.findByRole("button", { name });
      expect(button).toHaveProperty("disabled", true);
      const reason = document.getElementById(button.getAttribute("aria-describedby") ?? "");
      expect(reason?.closest(".editor-frame__assist")).toBeTruthy();
      expect(reason?.textContent).toMatch(/You used your 200 AI calls for today/);
    }
  });
});

describe("an analysis with more than one query", () => {
  beforeEach(() => overrideSwitch("explore_091", true));

  function stored(others: { refId: string; datasourceId: string }[], server = setup()) {
    const analysis = addAnalysis(server.areas.analyses, {
      title: "Racks per hall",
      datasourceId: PG_ID,
      query: { sql: "SELECT * FROM customers" },
    });
    for (const version of analysis.versions) {
      const model = version.model as { targets: unknown[] };
      model.targets.push(...others.map((one) => ({ ...one, query: { expr: "up" } })));
    }
    return { server, analysis };
  }
  /** B from a source the person may query, C from one they may not. */
  const OTHERS = [
    { refId: "B", datasourceId: PROM_ID },
    { refId: "C", datasourceId: "ds-gone" },
  ];
  const targetsOf = (one: { versions: { version: number; model: unknown }[] } | undefined) => {
    const versions = [...(one?.versions ?? [])].sort((a, b) => b.version - a.version);
    return (versions[0]?.model as { targets: unknown[] } | undefined)?.targets;
  };
  const kept = OTHERS.map((one) => ({ ...one, query: { expr: "up" } }));
  async function openChanged(id: string) {
    const { user } = renderApp(`/explore?analysis=${id}`);
    await screen.findByRole("region", { name: "Queries of this analysis" });
    fireEvent.change(screen.getByRole("textbox", { name: "Query" }), {
      target: { value: "SELECT name FROM customers" },
    });
    return user;
  }

  it("saves the first query and sends the others unchanged", async () => {
    const { analysis } = stored(OTHERS);
    const user = await openChanged(analysis.id);
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(analysis.versions).toHaveLength(2));
    expect(targetsOf(analysis)?.[0]).toMatchObject({
      refId: "A",
      query: { sql: "SELECT name FROM customers" },
    });
    expect(targetsOf(analysis)?.slice(1)).toEqual(kept);
  });

  /** Someone who may write analyses, but query only the sources granted to them. */
  function granted(sources: string[]) {
    const server = installFakeServer({
      signedIn: true,
      user: { ...TEST_USER, isServerAdmin: false, orgs: [{ id: "o1", name: "Org", role: "own" }] },
      rolePermissions: {
        own: ["dashboards:read", "folders:read", "analyses:read", "analyses:write"],
      },
    });
    for (const id of sources) {
      server.areas.datasources.grants[id] = "query";
    }
    return server;
  }
  const BLOCKED = "Another query uses a data source you may not query.";

  it("offers no copy with a query from a source the person may not query, and says why", async () => {
    const { server, analysis } = stored(OTHERS, granted([PG_ID, PROM_ID]));
    const user = await openChanged(analysis.id);
    await user.click(screen.getByRole("button", { name: "More save options" }));
    const saveAs = screen.getByRole("menuitem", { name: /^Save as/ });
    expect(saveAs.getAttribute("aria-disabled")).toBe("true");
    expect(saveAs.textContent).toContain(BLOCKED);
    await user.click(saveAs);
    expect(screen.queryByRole("dialog", { name: "Save as" })).toBeNull();
    await user.keyboard("{Escape}");
    // The shortcut says it too, without the source.
    fireEvent.keyDown(document.body, { key: "S", code: "KeyS", ctrlKey: true, shiftKey: true });
    expect(await screen.findByText(BLOCKED)).toBeTruthy();
    expect(screen.queryByRole("dialog", { name: "Save as" })).toBeNull();
    expect(server.areas.analyses.saves).toEqual([]);
  });

  it("says the same when the server refuses the copy", async () => {
    const others = [{ refId: "B", datasourceId: PROM_ID }];
    const { server, analysis } = stored(others, granted([PG_ID, PROM_ID]));
    const user = await openChanged(analysis.id);
    await user.click(screen.getByRole("button", { name: "More save options" }));
    await user.click(screen.getByRole("menuitem", { name: /^Save as/ }));
    const dialog = await screen.findByRole("dialog", { name: "Save as" });
    // The right goes while the dialog is open.
    delete server.areas.datasources.grants[PROM_ID];
    server.areas.analyses.refuseCreate = true;
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(await within(dialog).findByText(BLOCKED)).toBeTruthy();
  });

  it("takes the others unchanged into a copy", async () => {
    const others = [
      { refId: "B", datasourceId: PROM_ID },
      { refId: "C", datasourceId: PG_ID },
    ];
    const { server, analysis } = stored(others);
    const user = await openChanged(analysis.id);
    await user.click(screen.getByRole("button", { name: "More save options" }));
    await user.click(screen.getByRole("menuitem", { name: /^Save as/ }));
    const dialog = await screen.findByRole("dialog", { name: "Save as" });
    const name = within(dialog).getByRole("textbox", { name: "Name" });
    await user.clear(name);
    await user.type(name, "Racks, my copy");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    const copy = () =>
      server.areas.analyses.analyses.find(
        (one) => (one.versions[0]?.model as { title: string }).title === "Racks, my copy",
      );
    await waitFor(() => expect(copy()).toBeDefined());
    expect(targetsOf(copy())?.slice(1)).toEqual(
      others.map((one) => ({ ...one, query: { expr: "up" } })),
    );
    expect(analysis.versions).toHaveLength(1);
  });

  it("names the others with their sources above the editor, and says that they stay", async () => {
    const { analysis } = stored(OTHERS);
    renderApp(`/explore?analysis=${analysis.id}`);
    const note = await screen.findByRole("region", { name: "Queries of this analysis" });
    const items = within(note).getAllByRole("listitem");
    expect(items).toHaveLength(3);
    expect(items[0]?.textContent).toMatch(/^A.*edited here$/);
    expect(items[1]?.textContent).toMatch(/^B/);
    expect(items[1]?.textContent).not.toMatch(/not available/);
    expect(items[2]?.textContent).toBe("CData source not available to you");
    expect(note.textContent).toContain("B and C stay as they are when you save.");
    const text = screen.getByRole("textbox", { name: "Query" });
    expect(note.compareDocumentPosition(text) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("says nothing about an analysis with one query", async () => {
    const { analysis } = stored([]);
    renderApp(`/explore?analysis=${analysis.id}`);
    await screen.findByRole("heading", { level: 1, name: "Racks per hall" });
    expect(screen.queryByRole("region", { name: "Queries of this analysis" })).toBeNull();
  });
});

describe("Explore on a phone", () => {
  beforeEach(() => {
    overrideSwitch("explore_091", true);
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query === "(width < 48rem)",
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
  });
  afterEach(() => vi.unstubAllGlobals());

  const views = () => screen.findByRole("combobox", { name: "Result" });
  const options = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(await views());
    const all = screen.getAllByRole("option").map((one) => one.textContent);
    await user.keyboard("{Escape}");
    return all;
  };

  it("has the source, a menu and Run above, and the time range at the query", async () => {
    setup();
    const { user } = renderApp("/explore");
    const tools = await bar();
    expect(within(tools).getByRole("combobox", { name: "Data source" })).toBeTruthy();
    expect(
      within(tools)
        .getAllByRole("button")
        .map((one) => one.getAttribute("aria-label")),
    ).toEqual(["More", "Run query"]);
    const range = screen.getByRole("button", { name: /^Time range/ });
    expect(range.closest(".editor-frame__foot")).not.toBeNull();
    await user.click(within(tools).getByRole("button", { name: "More" }));
    const sheet = within(screen.getByRole("menu", { name: "More" }));
    for (const name of [/^Save/, /^Open/, "Copy link"]) {
      expect(sheet.getByRole("menuitem", { name })).toBeTruthy();
    }
    for (const name of ["History", /^Cheat sheet/, "Live"]) {
      expect(sheet.getByRole("menuitemcheckbox", { name })).toBeTruthy();
    }
  });

  it("offers the schema and the steps as views, before the first run too", async () => {
    setup();
    const { user } = renderApp("/explore");
    await waitFor(async () =>
      expect(await options(user)).toEqual(["Start here", "Schema", "Steps"]),
    );
    expect(document.querySelector(".explore__rail")).toBeNull();
    await user.click(await views());
    await user.click(screen.getByRole("option", { name: "Schema" }));
    const search = await screen.findByRole("searchbox", { name: "Search the schema" });
    expect(search.closest(".explore__result")).not.toBeNull();
    await user.click(screen.getByRole("button", { name: "Close schema" }));
    expect(screen.queryByRole("searchbox", { name: "Search the schema" })).toBeNull();
    expect((await views()).textContent).toContain("Start here");
  });

  it("opens the history in the result's place, and a run brings the result back", async () => {
    setup();
    const { user } = renderApp("/explore");
    fireEvent.change(await screen.findByRole("textbox", { name: "Query" }), {
      target: { value: "SELECT * FROM customers" },
    });
    await user.click(within(await bar()).getByRole("button", { name: "More" }));
    await user.click(screen.getByRole("menuitemcheckbox", { name: "History" }));
    expect(await screen.findByRole("button", { name: "Close history" })).toBeTruthy();
    expect((await views()).textContent).toContain("History");
    await user.click(within(await bar()).getByRole("button", { name: "Run query" }));
    await screen.findByText("Grace");
    expect(screen.queryByRole("button", { name: "Close history" })).toBeNull();
    // How much came back stands in the select, how long it took at the foot.
    expect((await views()).textContent).toMatch(/ · \d+ rows?/);
    expect(screen.getByText(/^\d+ ms$/)).toBeTruthy();
  });

  it("closes the card with Back, and stays on the page", async () => {
    setup();
    const { app, user } = renderApp("/explore/saved");
    await screen.findByRole("heading", { level: 1 });
    await act(() => app.router.navigate({ to: "/explore", search: {} }));
    await user.click(within(await bar()).getByRole("button", { name: "More" }));
    await user.click(screen.getByRole("menuitemcheckbox", { name: "History" }));
    await screen.findByRole("button", { name: "Close history" });
    act(() => app.router.history.back());
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "Close history" })).toBeNull(),
    );
    expect(app.router.state.location.pathname).toBe("/explore");
    act(() => app.router.history.back());
    await waitFor(() => expect(app.router.state.location.pathname).toBe("/explore/saved"));
  });

  it("closes the card with Back before it asks about unsaved changes", async () => {
    const server = setup();
    const analysis = addAnalysis(server.areas.analyses, {
      title: "Orders by day",
      datasourceId: PG_ID,
      query: { sql: "SELECT * FROM customers" },
    });
    const { app, user } = renderApp("/explore/saved");
    await screen.findByRole("heading", { level: 1 });
    await act(() => app.router.navigate({ to: "/explore", search: { analysis: analysis.id } }));
    fireEvent.change(await screen.findByRole("textbox", { name: "Query" }), {
      target: { value: "SELECT name FROM customers" },
    });
    await within(trail()).findByText("Changed");
    await user.click(within(await bar()).getByRole("button", { name: "More" }));
    await user.click(screen.getByRole("menuitemcheckbox", { name: "History" }));
    await screen.findByRole("button", { name: "Close history" });
    act(() => app.router.history.back());
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "Close history" })).toBeNull(),
    );
    expect(screen.queryByRole("dialog")).toBeNull();
    act(() => app.router.history.back());
    expect(await screen.findByRole("dialog")).toBeTruthy();
    expect(app.router.state.location.pathname).toBe("/explore");
  });

  it("takes the focus along when what was pressed goes with the card", async () => {
    setup();
    const { user } = renderApp("/explore");
    fireEvent.change(await screen.findByRole("textbox", { name: "Query" }), {
      target: { value: "SELECT * FROM customers" },
    });
    await user.click(within(await bar()).getByRole("button", { name: "Run query" }));
    await screen.findByText("Grace");
    await user.click(within(await bar()).getByRole("button", { name: "More" }));
    await user.click(screen.getByRole("menuitemcheckbox", { name: "History" }));
    // Loading an entry closes the card, and the entry with it.
    await user.click(await screen.findByRole("button", { name: /SELECT \* FROM customers/ }));
    await waitFor(async () => expect(document.activeElement).toBe(await views()));
  });

  it("says in words why an entry does nothing", async () => {
    setup();
    const { user } = renderApp("/explore");
    await user.click(await screen.findByRole("button", { name: "Go on with the result" }));
    const add = screen.getByRole("menuitem", { name: /^Add to dashboard/ });
    expect(add.textContent).toContain("Not run yet");
  });

  it("adds a step from the menu at the result", async () => {
    setup();
    const { user } = renderApp("/explore");
    await user.click(await screen.findByRole("button", { name: "Go on with the result" }));
    await user.click(screen.getByRole("menuitem", { name: "Add step" }));
    expect(await screen.findByRole("dialog", { name: "Add step" })).toBeTruthy();
    expect((await views()).textContent).toContain("Steps");
  });
});

describe("the result and the cards beside it", () => {
  beforeEach(() => overrideSwitch("explore_091", true));

  const result = () => screen.findByRole("region", { name: "Result" });
  const named = (name: string) => screen.getByRole("button", { name });
  async function runQuery() {
    fireEvent.change(await screen.findByRole("textbox", { name: "Query" }), {
      target: { value: "SELECT * FROM customers" },
    });
    fireEvent.click(within(await bar()).getByRole("button", { name: "Run query" }));
    await screen.findByText("Grace");
  }

  it("has its row before the first run, and the tabs, size and ways on after it", async () => {
    setup();
    renderApp("/explore");
    const row = within(await result());
    expect(row.getByText("Not run yet", { selector: "p" })).toBeTruthy();
    expect(row.getByRole("button", { name: "Add step" })).toBeTruthy();
    expect(named("Add to dashboard…").getAttribute("aria-disabled")).toBe("true");
    await runQuery();
    const ran = within(await result());
    expect(ran.getAllByRole("tab").length).toBeGreaterThan(1);
    expect(ran.getByRole("combobox", { name: "Visualization" })).toBeTruthy();
    expect(ran.getByText(/^\d+ rows? · \d+ ms$/)).toBeTruthy();
    expect(named("Add to dashboard…").hasAttribute("aria-disabled")).toBe(false);
    // The panel is named by its tab, and the old places of the buttons are gone.
    expect(ran.getByRole("tabpanel").getAttribute("aria-labelledby")).toMatch(/-tab$/);
    expect(document.querySelector(".explore__aside-actions")).toBeNull();
    expect(document.querySelector(".explore__result-bar")).toBeNull();
  });

  it("opens the steps with the list to add from, and closes them to their button", async () => {
    setup();
    const { user } = renderApp("/explore");
    await runQuery();
    expect(screen.queryByRole("heading", { level: 2, name: /^Steps/ })).toBeNull();
    await user.click(named("Add step"));
    const list = await screen.findByRole("dialog", { name: "Add step" });
    await user.type(within(list).getByRole("searchbox"), "limit{Enter}");
    const button = await screen.findByRole("button", { name: "Steps 1", pressed: true });
    const card = document.getElementById(button.getAttribute("aria-controls") ?? "");
    expect(within(card as HTMLElement).getByRole("heading", { level: 2 }).textContent).toBe(
      "Steps 1",
    );
    await user.click(within(card as HTMLElement).getByRole("button", { name: "Close steps" }));
    expect(screen.getByRole("button", { name: "Steps 1", pressed: false })).toBe(button);
    expect(document.activeElement).toBe(button);
  });

  it("keeps the focus on the button that opens a card, and gives it back", async () => {
    setup();
    const { user } = renderApp("/explore");
    const history = within(await bar()).getByRole("button", { name: "History" });
    expect(history.hasAttribute("aria-controls")).toBe(false);
    await user.click(history);
    expect(document.activeElement).toBe(history);
    const card = document.getElementById(history.getAttribute("aria-controls") ?? "");
    expect(card).not.toBeNull();
    await user.click(within(card as HTMLElement).getByRole("button", { name: "Close history" }));
    expect(document.activeElement).toBe(history);
    expect(history.getAttribute("aria-pressed")).toBe("false");
  });

  it("remembers that the schema was closed, and gives the result the whole width", async () => {
    setup();
    const first = renderApp("/explore");
    const toggle = await within(await bar()).findByRole("button", {
      name: "Schema",
      pressed: true,
    });
    const card = document.getElementById(toggle.getAttribute("aria-controls") ?? "");
    await first.user.click(
      within(card as HTMLElement).getByRole("button", { name: "Close schema" }),
    );
    expect(document.activeElement).toBe(toggle);
    expect(document.querySelector(".explore__body--whole")).not.toBeNull();
    expect(document.querySelector(".explore__rail")).toBeNull();
    first.unmount();
    renderApp("/explore");
    expect(
      await within(await bar()).findByRole("button", { name: "Schema", pressed: false }),
    ).toBeTruthy();
  });
});

const none = () => undefined;
const SOURCE = { id: "ds", name: "Site metrics", kind: "postgres", createdAt: 0 };
const ACTIONS = {
  save: vi.fn(),
  saveAs: vi.fn(),
  rename: vi.fn(),
  move: vi.fn(),
  versions: vi.fn(),
  discard: vi.fn(),
};
const ALL: WorkBarProps = {
  sources: [SOURCE],
  source: SOURCE,
  onSource: none,
  saved: null,
  meId: "me",
  onOpen: none,
  history: { on: false, toggle: none },
  onCopyLink: none,
  help: { on: false, toggle: none },
  schema: { on: false, toggle: none },
  range: { from: "now-1h", to: "now" },
  onRange: none,
  live: { on: false, toggle: none },
  save: { dirty: false, mayWrite: false, busy: false, actions: ACTIONS },
  running: false,
  runDisabled: false,
  onRun: none,
};
const names = () =>
  screen
    .getAllByRole("button")
    .map((one) => one.getAttribute("aria-label") ?? one.textContent)
    .map((name) => (name?.startsWith("Time range") ? "Time range" : name));

describe("the work bar", () => {
  it("has its controls in the order they show, each a tab stop", async () => {
    const user = userEvent.setup();
    render(<WorkBar {...ALL} />);
    const order = [
      "Open",
      "History",
      "Copy link",
      "Cheat sheet",
      "Schema",
      "Time range",
      "Live",
      "Save",
      "Run query",
    ];
    expect(names()).toEqual(order);
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole("combobox", { name: "Data source" }));
    for (const one of screen.getAllByRole("button")) {
      await user.tab();
      expect(document.activeElement).toBe(one);
    }
  });

  it("leaves out what the person may not use", () => {
    render(
      <WorkBar
        {...ALL}
        onOpen={undefined}
        help={undefined}
        schema={undefined}
        save={undefined}
      />,
    );
    expect(names()).toEqual(["History", "Copy link", "Time range", "Live", "Run query"]);
  });

  it("keeps the focus on Save while it saves, and saves once", async () => {
    const user = userEvent.setup();
    const save = { dirty: true, mayWrite: true, busy: false, actions: ACTIONS };
    const view = render(<WorkBar {...ALL} save={save} />);
    const button = screen.getByRole("button", { name: "Save" });
    await user.click(button);
    view.rerender(<WorkBar {...ALL} save={{ ...save, busy: true }} />);
    await user.keyboard("{Enter}");
    expect(ACTIONS.save).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(button);
    expect(button.getAttribute("aria-busy")).toBe("true");
  });

  it("tells a run with the mouse from one with the keyboard", async () => {
    const user = userEvent.setup();
    const onRun = vi.fn();
    render(<WorkBar {...ALL} onRun={onRun} />);
    const run = screen.getByRole("button", { name: "Run query" });
    await user.click(run);
    run.focus();
    await user.keyboard("{Enter}");
    expect(onRun.mock.calls).toEqual([[true], [false]]);
  });
});

describe("the work bar where it gets narrow", () => {
  let report: () => void = none;
  let room = 2000;

  beforeEach(() => {
    room = 2000;
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(callback: () => void) {
          report = callback;
        }
        observe() {}
        disconnect() {}
      },
    );
    vi.stubGlobal("requestAnimationFrame", (callback: () => void) => {
      callback();
      return 1;
    });
    // Every control is 100 px wide, without gaps; the row is as wide as the page gives it.
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (
      this: Element,
    ) {
      const needed = this.querySelectorAll(".toolbar-row__item").length * 100;
      const row = this.matches(".toolbar-row");
      const width = !row ? 0 : this.hasAttribute("data-measure") ? needed : room;
      return new DOMRect(0, 0, width, 32);
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("folds the icons into More under their names, then shortens Save and Run", async () => {
    const user = userEvent.setup();
    const toggle = vi.fn();
    render(<WorkBar {...ALL} history={{ on: true, toggle }} />);
    // The source and its mark, five icons, the divider, and four controls after it.
    act(() => {
      room = 900;
      report();
    });
    expect(names()).toEqual(["More", "Time range", "Live", "Save", "Run query"]);
    await user.click(screen.getByRole("button", { name: "More" }));
    const menu = screen.getByRole("menu", { name: "More" });
    const history = within(menu).getByRole("menuitemcheckbox", { name: "History" });
    expect(history.getAttribute("aria-checked")).toBe("true");
    expect(within(menu).getByRole("menuitem", { name: /^Open/ })).toBeTruthy();
    expect(within(menu).getByRole("menuitem", { name: "Copy link" })).toBeTruthy();
    expect(within(menu).getByRole("menuitemcheckbox", { name: /^Cheat sheet/ })).toBeTruthy();
    await user.click(history);
    expect(toggle).toHaveBeenCalledTimes(1);

    act(() => {
      room = 300;
      report();
    });
    expect(screen.getByRole("button", { name: "Run query" }).textContent).toBe("Run");
    expect(screen.getByRole("button", { name: "Save" }).textContent).toBe("");
  });
});
