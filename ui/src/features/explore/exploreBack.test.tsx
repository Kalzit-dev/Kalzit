import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App, createApp } from "../../app/app";
import { sampleSchema } from "../../documents/schema";
import { browserHistoryAmong, historyMoves } from "../../test/browserHistory";
import { installFakeServer, TEST_USER } from "../../test/fakeServer";
import "../../test/renderApp";
import { catalogOption, openCatalog } from "../../test/stepCatalog";
import { addAnalysis } from "../analyses/test/fakeAnalyses";
import { PG_ID } from "../datasources/test/fakeDatasources";

/**
 * The Back button in Explore, against a real browser history with pages on both sides: the
 * memory history of `renderApp` asks no guard about Back.
 */
let cleanup = () => {};
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function setup() {
  return installFakeServer({
    signedIn: true,
    user: { ...TEST_USER, isServerAdmin: false, orgs: [{ id: "o1", name: "Org", role: "editor" }] },
  });
}

/** Explore at `path`, with two pages behind it and one ahead. */
async function open(path = "/explore") {
  const pages = ["/dashboards", "/explore/saved", path, "/data-sources"];
  const { history, destroy } = await browserHistoryAmong(pages, 2);
  cleanup = destroy;
  const app = createApp({ history, retry: false });
  render(<App app={app} />);
  await screen.findByRole("group", { name: "Query" });
  return { app, user: userEvent.setup() };
}

const back = () => window.history.back();
/** Presses Back where something holds it, until the browser is back on the page. */
const heldBack = () => act(() => historyMoves(2, back));

function asPhone() {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query === "(width < 48rem)",
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
}

/** Opens a saved analysis and changes its query. */
async function openChanged() {
  const server = setup();
  const analysis = addAnalysis(server.areas.analyses, {
    title: "Orders by day",
    datasourceId: PG_ID,
    query: { sql: "SELECT * FROM customers" },
  });
  const opened = await open(`/explore?analysis=${analysis.id}`);
  await screen.findByRole("heading", { level: 1, name: "Orders by day" });
  fireEvent.change(await screen.findByRole("textbox", { name: "Query" }), {
    target: { value: "SELECT name FROM customers" },
  });
  await screen.findByText("Changed");
  return opened;
}

async function openHistoryCard(user: ReturnType<typeof userEvent.setup>) {
  const bar = await screen.findByRole("group", { name: "Query" });
  await user.click(within(bar).getByRole("button", { name: "More" }));
  await user.click(screen.getByRole("menuitemcheckbox", { name: "History" }));
  await screen.findByRole("button", { name: "Close history" });
}
const historyClosed = () =>
  waitFor(() => expect(screen.queryByRole("button", { name: "Close history" })).toBeNull());

/** "Add step" from the menu at the result of a phone. */
async function addStep(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole("button", { name: "Go on with the result" }));
  await user.click(screen.getByRole("menuitem", { name: "Add step" }));
}
const stepsCard = () => screen.queryByRole("button", { name: "Close steps" });

describe("moving within Explore", () => {
  const asks = () => screen.findByRole("dialog", { name: "Discard the changes?" });
  const text = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Query" }).value;

  it("asks before Back puts another analysis in place of unsaved changes", async () => {
    const server = setup();
    const add = (title: string, sql: string) =>
      addAnalysis(server.areas.analyses, { title, datasourceId: PG_ID, query: { sql } });
    const one = add("One", "SELECT 1 FROM customers");
    const two = add("Two", "SELECT 2 FROM customers");
    const { app, user } = await open(`/explore?analysis=${one.id}`);
    await screen.findByRole("heading", { level: 1, name: "One" });
    await act(() => app.router.navigate({ to: "/explore", search: { analysis: two.id } }));
    await screen.findByRole("heading", { level: 1, name: "Two" });
    fireEvent.change(await screen.findByRole("textbox", { name: "Query" }), {
      target: { value: "SELECT unsaved FROM customers" },
    });
    await screen.findByText("Changed");
    act(back);
    await user.click(within(await asks()).getByRole("button", { name: "Stay" }));
    expect(text()).toBe("SELECT unsaved FROM customers");
    expect(screen.getByRole("heading", { level: 1, name: "Two" })).toBeTruthy();
  });

  it("asks before Back reloads the analysis the editor was taken from", async () => {
    const { app, user } = await openChanged();
    // The trail's "Explore" leaves the analysis and keeps the editor: no question.
    await act(() => app.router.navigate({ to: "/explore" }));
    await waitFor(() =>
      expect(screen.queryByRole("heading", { level: 1, name: "Orders by day" })).toBeNull(),
    );
    expect(text()).toBe("SELECT name FROM customers");
    act(back);
    await user.click(within(await asks()).getByRole("button", { name: "Discard" }));
    await screen.findByRole("heading", { level: 1, name: "Orders by day" });
    await waitFor(() => expect(text()).toBe("SELECT * FROM customers"));
  });

  it("asks before leaving Explore with changes of the analysis it was taken from", async () => {
    const { app, user } = await openChanged();
    await act(() => app.router.navigate({ to: "/explore" }));
    await waitFor(() =>
      expect(screen.queryByRole("heading", { level: 1, name: "Orders by day" })).toBeNull(),
    );
    act(() => void app.router.navigate({ to: "/data-sources" }));
    const question = await asks();
    expect(question.textContent).toContain("“Orders by day” has changes");
    await user.click(within(question).getByRole("button", { name: "Discard" }));
    await waitFor(() => expect(app.router.state.location.pathname).toBe("/data-sources"));
  });

  it("asks before an analysis replaces steps added to a result", async () => {
    const server = setup();
    const stored = addAnalysis(server.areas.analyses, {
      title: "Stored",
      datasourceId: PG_ID,
      query: { sql: "SELECT 1 FROM customers" },
    });
    const { app, user } = await open();
    fireEvent.change(await screen.findByRole("textbox", { name: "Query" }), {
      target: { value: "SELECT * FROM customers" },
    });
    await user.click(screen.getByRole("button", { name: "Run query" }));
    await screen.findByText("Grace");
    await user.click(catalogOption(await openCatalog(user), "Limit"));
    await screen.findByRole("listitem", { name: "Step 1" });
    act(() => void app.router.navigate({ to: "/explore", search: { analysis: stored.id } }));
    await user.click(within(await asks()).getByRole("button", { name: "Stay" }));
    expect(screen.getByRole("listitem", { name: "Step 1" })).toBeTruthy();
  });

  it("asks before an analysis replaces a query that never ran, and not once it ran", async () => {
    const server = setup();
    const stored = addAnalysis(server.areas.analyses, {
      title: "Stored",
      datasourceId: PG_ID,
      query: { sql: "SELECT 1 FROM customers" },
    });
    const { app, user } = await open();
    const write = async (value: string) =>
      fireEvent.change(await screen.findByRole("textbox", { name: "Query" }), {
        target: { value },
      });
    await write("SELECT typed FROM customers");
    act(() => void app.router.navigate({ to: "/explore", search: { analysis: stored.id } }));
    await user.click(within(await asks()).getByRole("button", { name: "Stay" }));
    expect(text()).toBe("SELECT typed FROM customers");
    // Run, it is in the history.
    await user.click(screen.getByRole("button", { name: "Run query" }));
    await screen.findByText("Grace");
    await act(() => app.router.navigate({ to: "/explore", search: { analysis: stored.id } }));
    await screen.findByRole("heading", { level: 1, name: "Stored" });
  });

  it("asks nothing on leaving Explore with a query that is no analysis", async () => {
    setup();
    const { app } = await open();
    fireEvent.change(await screen.findByRole("textbox", { name: "Query" }), {
      target: { value: "SELECT typed FROM customers" },
    });
    await act(() => app.router.navigate({ to: "/data-sources" }));
    await waitFor(() => expect(app.router.state.location.pathname).toBe("/data-sources"));
    expect(screen.queryByRole("dialog", { name: "Discard the changes?" })).toBeNull();
  });
});

describe("Back in Explore on a phone", () => {
  beforeEach(asPhone);

  it("closes the card, and stays on the page", async () => {
    setup();
    const { app, user } = await open();
    await openHistoryCard(user);
    await heldBack();
    await historyClosed();
    expect(app.router.state.location.pathname).toBe("/explore");
    act(back);
    await waitFor(() => expect(app.router.state.location.pathname).toBe("/explore/saved"));
  });

  it("closes the card before it asks about unsaved changes", async () => {
    const { app, user } = await openChanged();
    await openHistoryCard(user);
    await heldBack();
    await historyClosed();
    expect(screen.queryByRole("dialog", { name: "Discard the changes?" })).toBeNull();
    act(back);
    expect(await screen.findByRole("dialog", { name: "Discard the changes?" })).toBeTruthy();
    expect(app.router.state.location.pathname).toBe("/explore");
  });

  it("closes the list of steps first, then their card", async () => {
    setup();
    const { app, user } = await open();
    await addStep(user);
    await screen.findByRole("dialog", { name: "Add step" });
    await heldBack();
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Add step" })).toBeNull());
    expect(stepsCard()).not.toBeNull();
    await heldBack();
    await waitFor(() => expect(stepsCard()).toBeNull());
    expect(app.router.state.location.pathname).toBe("/explore");
  });

  it("closes the steps of a result that takes none, as the button in the card does", async () => {
    const server = setup();
    const documents = [{ _id: "1", status: "paid" }];
    server.areas.datasources.respond = () => ({
      result: {
        shape: "documents",
        documents: { documents, schema: sampleSchema(documents), notices: [] },
      },
    });
    const { app, user } = await open();
    fireEvent.change(await screen.findByRole("textbox", { name: "Query" }), {
      target: { value: "SELECT * FROM customers" },
    });
    await user.click(screen.getByRole("button", { name: "Run query" }));
    await screen.findByRole("tree", { name: "Result" });
    for (const close of [() => user.click(stepsCard() as HTMLElement), heldBack]) {
      await addStep(user);
      expect(stepsCard()).not.toBeNull();
      expect(screen.queryByRole("dialog", { name: "Add step" })).toBeNull();
      await close();
      await waitFor(() => expect(stepsCard()).toBeNull());
    }
    expect(app.router.state.location.pathname).toBe("/explore");
  });
});

describe("Back in Explore", () => {
  it("closes the list of steps first", async () => {
    setup();
    const { app, user } = await open();
    await user.click(await screen.findByRole("button", { name: "Add step" }));
    await screen.findByRole("dialog", { name: "Add step" });
    await heldBack();
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Add step" })).toBeNull());
    expect(app.router.state.location.pathname).toBe("/explore");
  });

  it("asks once about unsaved changes when pressed twice, and Stay keeps page and query", async () => {
    const { app, user } = await openChanged();
    // The question holds both presses: the browser returns with the answer, over both pages.
    await act(() => historyMoves(1, back));
    await screen.findByRole("dialog", { name: "Discard the changes?" });
    await act(() => historyMoves(1, back));
    expect(window.location.pathname).toBe("/dashboards");
    const ask = screen.getByRole("dialog", { name: "Discard the changes?" });
    const stay = within(ask).getByRole("button", { name: "Stay" });
    await historyMoves(1, () => user.click(stay));
    expect(window.location.pathname).toBe("/explore");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(app.router.state.location.pathname).toBe("/explore");
    expect(screen.getByRole("textbox", { name: "Query" })).toHaveProperty(
      "value",
      "SELECT name FROM customers",
    );
  });
});
