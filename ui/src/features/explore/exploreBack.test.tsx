import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App, createApp } from "../../app/app";
import { sampleSchema } from "../../documents/schema";
import { overrideSwitch } from "../../lib/switches";
import { browserHistoryAmong } from "../../test/browserHistory";
import { installFakeServer, TEST_USER } from "../../test/fakeServer";
import "../../test/renderApp";
import { addAnalysis } from "../analyses/test/fakeAnalyses";
import { PG_ID } from "../datasources/test/fakeDatasources";

/**
 * The Back button in Explore, against a real browser history with pages on both sides: the
 * memory history of `renderApp` asks no guard about Back.
 */
let cleanup = () => {};
beforeEach(() => overrideSwitch("explore_091", true));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.localStorage.clear();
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

const back = () => act(() => window.history.back());
/** A press that was held has put the browser back on the page. */
const held = async () => {
  await waitFor(() => expect(window.location.pathname).toBe("/explore"));
  await act(() => new Promise((done) => setTimeout(done, 50)));
};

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

describe("Back in Explore on a phone", () => {
  beforeEach(asPhone);

  it("closes the card, and stays on the page", async () => {
    setup();
    const { app, user } = await open();
    await openHistoryCard(user);
    back();
    await historyClosed();
    await held();
    expect(app.router.state.location.pathname).toBe("/explore");
    back();
    await waitFor(() => expect(app.router.state.location.pathname).toBe("/explore/saved"));
  });

  it("closes the card before it asks about unsaved changes", async () => {
    const { app, user } = await openChanged();
    await openHistoryCard(user);
    back();
    await historyClosed();
    await held();
    expect(screen.queryByRole("dialog")).toBeNull();
    back();
    expect(await screen.findByRole("dialog", { name: "Discard the changes?" })).toBeTruthy();
    expect(app.router.state.location.pathname).toBe("/explore");
  });

  it("closes the list of steps first, then their card", async () => {
    setup();
    const { app, user } = await open();
    await addStep(user);
    await screen.findByRole("dialog", { name: "Add step" });
    back();
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Add step" })).toBeNull());
    await held();
    expect(stepsCard()).not.toBeNull();
    back();
    await waitFor(() => expect(stepsCard()).toBeNull());
    await held();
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
    for (const close of [
      () => user.click(stepsCard() as HTMLElement),
      async () => {
        back();
        await held();
      },
    ]) {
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
    back();
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Add step" })).toBeNull());
    await held();
    expect(app.router.state.location.pathname).toBe("/explore");
  });

  it("asks once about unsaved changes when pressed twice, and Stay keeps page and query", async () => {
    const { app, user } = await openChanged();
    back();
    await screen.findByRole("dialog", { name: "Discard the changes?" });
    back();
    await waitFor(() => expect(window.location.pathname).toBe("/dashboards"));
    await act(() => new Promise((done) => setTimeout(done, 50)));
    const ask = screen.getByRole("dialog", { name: "Discard the changes?" });
    await user.click(within(ask).getByRole("button", { name: "Stay" }));
    await held();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(app.router.state.location.pathname).toBe("/explore");
    expect(screen.getByRole("textbox", { name: "Query" })).toHaveProperty(
      "value",
      "SELECT name FROM customers",
    );
  });
});
