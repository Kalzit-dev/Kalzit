import { act, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { signOutDrafts } from "../../lib/draftStorage";
import { dismissToast } from "../../lib/toasts";
import { installFakeServer, TEST_PASSWORD, TEST_USER } from "../../test/fakeServer";
import { renderApp } from "../../test/renderApp";
import { PG_ID } from "../datasources/test/fakeDatasources";
import { readDraft, writeDraft } from "./draftStore";
import { emptyModel, type PanelModel } from "./model";
import { addDashboard, latest, type StoredDashboard } from "./test/fakeDashboards";

/**
 * Unsaved work on a dashboard is not lost (bug hunt 0.9.2, DASH-1, 2, 3, 5, 12 and 26): a newer
 * version, a failed read, a slow or refused save and Undo after a save leave it on the page. The
 * same in a browser: e2e/dashboard-lost-work.spec.ts.
 */

const PATH = "/api/orgs/o1/dashboards/d-main";
const OWNER = { userId: TEST_USER.id, orgId: "o1" };

const panel = (id: string, title: string, x: number): PanelModel => ({
  id,
  type: "table",
  title,
  grid: { x, y: 0, w: 12, h: 8 },
  targets: [{ refId: "A", datasourceId: PG_ID, query: { sql: "SELECT * FROM orders" } }],
  transformations: [],
  options: {},
  fieldConfig: {},
});

function setup() {
  const server = installFakeServer({
    signedIn: true,
    user: { ...TEST_USER, isServerAdmin: false, orgs: [{ id: "o1", name: "Org", role: "editor" }] },
  });
  const stored = addDashboard(server.areas.dashboards, "d-main", {
    ...emptyModel("Main"),
    panels: [panel("p1", "Orders", 0), panel("p2", "Stock", 12)],
  });
  return { server, stored };
}

type Rendered = ReturnType<typeof renderApp>;

function saveElsewhere(stored: StoredDashboard) {
  const last = latest(stored);
  stored.versions.push({
    ...last,
    version: last.version + 1,
    model: { ...last.model, title: "Main by Anna" },
  });
}

/**
 * As after a lost connection: everything on the page is read again. The query cache tells the page
 * in a task of its own, so this waits for that too: what a test then finds is what was drawn.
 */
const readAgain = (app: Rendered["app"]) =>
  act(async () => {
    await app.queryClient.invalidateQueries();
    await new Promise((done) => setTimeout(done, 0));
  });

async function openEditing() {
  const rendered = renderApp("/dashboards/d-main?edit=true");
  await screen.findByRole("article", { name: "Orders" });
  await screen.findByRole("button", { name: "Save dashboard" });
  return rendered;
}

async function deleteStock(user: Rendered["user"]) {
  const card = screen.getByRole("article", { name: "Stock" });
  within(card).getByRole("button", { name: "Panel menu of “Stock”" }).focus();
  await user.keyboard("{Delete}");
  await waitFor(() => expect(screen.queryByRole("article", { name: "Stock" })).toBeNull());
}

async function submitSave(user: Rendered["user"]) {
  await user.click(screen.getByRole("button", { name: "Save dashboard" }));
  const dialog = screen.getByRole("dialog", { name: "Save dashboard" });
  await user.click(within(dialog).getByRole("button", { name: "Save" }));
  return dialog;
}

const LATE = "No answer yet. The save may still arrive.";

/** Time passes for the page; the answer that is held does not come. */
const pass = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

const savesOf = (server: ReturnType<typeof setup>["server"]) =>
  server.calls.filter((call) => call.method === "PUT" && call.path === PATH).length;

afterEach(() => {
  vi.useRealTimers();
});

/** On the sign-in page, as the account the server knows. */
async function signIn(user: Rendered["user"]) {
  await user.click(await screen.findByLabelText("Email address"));
  await user.paste(TEST_USER.email);
  await user.click(screen.getByLabelText("Password"));
  await user.paste(TEST_PASSWORD);
  await user.click(screen.getByRole("button", { name: "Sign in" }));
}

describe("a session that ends while editing (DASH-14, SHELL-6)", () => {
  async function endedOnSave() {
    const { server } = setup();
    const rendered = renderApp("/dashboards/d-main?edit=true");
    await screen.findByRole("article", { name: "Orders" });
    await screen.findByRole("button", { name: "Save dashboard" });
    await deleteStock(rendered.user);
    server.state.signedIn = false;
    await submitSave(rendered.user);
    // No question: the change is kept, as the sign-in page promises.
    await screen.findByText("Your session has expired.");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(readDraft(OWNER, "d-main")).not.toBeNull();
    return { ...rendered, server };
  }

  it("goes on with the change once the same person signed in again", async () => {
    const { user } = await endedOnSave();
    await signIn(user);
    expect(await screen.findByRole("article", { name: "Orders" })).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole("article", { name: "Stock" })).toBeNull());
    expect(screen.getByRole("button", { name: "Save dashboard" })).toHaveProperty(
      "disabled",
      false,
    );
  });

  it("is gone when someone else signs in", async () => {
    const { app, user, server } = await endedOnSave();
    server.state.user = { ...server.state.user, id: "u2", name: "Someone else" };
    await signIn(user);
    expect(await screen.findByRole("article", { name: "Stock" })).toBeTruthy();
    // Nor does the save that was refused stay with the page.
    const sent = app.queryClient.getMutationCache().getAll();
    expect(sent.filter((one) => JSON.stringify(one.state.variables)?.includes("Orders"))).toEqual(
      [],
    );
    expect(readDraft(OWNER, "d-main")).toBeNull();
  });

  it("asks when the browser cannot keep the latest change", async () => {
    const { server } = setup();
    const { app, user, location } = await openEditing();
    await deleteStock(user);
    // An earlier state of the work is kept; the latest finds no room.
    expect(readDraft(OWNER, "d-main")).not.toBeNull();
    const full = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    server.state.signedIn = false;
    await submitSave(user);
    await screen.findByRole("dialog", { name: "Leave without saving?" });
    // It stays, and the work behind it.
    await waitFor(() => expect(app.queryClient.isFetching()).toBe(0));
    expect(screen.getByRole("dialog", { name: "Leave without saving?" })).toBeTruthy();
    expect(location().pathname).toBe("/dashboards/d-main");
    expect(screen.getByText("Orders")).toBeTruthy();
    expect(screen.queryByText("Stock")).toBeNull();
    full.mockRestore();
    signOutDrafts(undefined);
  });
});

describe("another tab of the browser signs out or in while this one is editing", () => {
  const original = window.location;
  const reload = vi.fn();

  beforeEach(() => {
    reload.mockReset();
    Object.defineProperty(window, "location", {
      configurable: true,
      value: { ...original, origin: original.origin, reload },
    });
  });

  afterEach(() => {
    Object.defineProperty(window, "location", { configurable: true, value: original });
  });

  const keptKeys = () =>
    Object.keys(window.sessionStorage).filter((key) => key.startsWith("kalzit.draft."));

  /** What signing out in another tab leaves in the storage the tabs share. */
  function signedOutThere() {
    const key = `kalzit.signedOut.${TEST_USER.id}`;
    window.localStorage.setItem(key, "1");
    return new StorageEvent("storage", { key, newValue: "1" });
  }

  it("gives way to the sign-in page at once and keeps nothing (1086-1)", async () => {
    const { server } = setup();
    const { user } = await openEditing();
    await deleteStock(user);
    expect(keptKeys()).toHaveLength(1);
    server.state.signedIn = false;
    window.dispatchEvent(signedOutThere());
    expect(await screen.findByText("You have signed out.")).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(keptKeys()).toEqual([]);
  });

  it("does so when it wakes up, before it keeps anything", async () => {
    const { server } = setup();
    const { user } = await openEditing();
    await deleteStock(user);
    server.state.signedIn = false;
    signedOutThere();
    window.dispatchEvent(new Event("pagehide"));
    expect(keptKeys()).toEqual([]);
    window.dispatchEvent(new Event("focus"));
    expect(await screen.findByText("You have signed out.")).toBeTruthy();
  });

  /** Goes on to the data sources; the unsaved change is given up when asked. */
  async function goOn(user: Rendered["user"]) {
    const nav = screen.getByRole("navigation", { name: "Main navigation" });
    await user.click(within(nav).getByRole("link", { name: "Data sources" }));
    const leave = await screen.findByRole("dialog", { name: "Leave without saving?" });
    await user.click(within(leave).getByRole("button", { name: "Leave" }));
  }

  it("loads anew when another account has signed in, and keeps nothing for it", async () => {
    const { server } = setup();
    const { user } = await openEditing();
    await deleteStock(user);
    server.state.user = { ...server.state.user, id: "u2", name: "Someone else" };
    await goOn(user);
    await waitFor(() => expect(reload).toHaveBeenCalledOnce());
    // What the page still writes while it goes.
    window.dispatchEvent(new Event("pagehide"));
    expect(keptKeys()).toEqual([]);
    expect(screen.queryByRole("heading", { level: 1, name: "Data sources" })).toBeNull();
  });

  it("loads anew when only the organization changed", async () => {
    const { server } = setup();
    const { user } = await openEditing();
    await deleteStock(user);
    server.state.user = {
      ...server.state.user,
      orgs: [{ id: "o2", name: "Other", role: "editor" }],
    };
    await goOn(user);
    await waitFor(() => expect(reload).toHaveBeenCalledOnce());
    window.dispatchEvent(new Event("pagehide"));
    expect(keptKeys().filter((key) => key.includes(".o2."))).toEqual([]);
    expect(screen.queryByRole("heading", { level: 1, name: "Data sources" })).toBeNull();
  });

  it("stays as it is while the same person is signed in", async () => {
    setup();
    const { user } = await openEditing();
    await deleteStock(user);
    await goOn(user);
    expect(await screen.findByRole("heading", { level: 1, name: "Data sources" })).toBeTruthy();
    expect(reload).not.toHaveBeenCalled();
  });
});

const newerNotice = () => screen.queryByText(/There is a newer saved version/);

describe("a newer version read while editing", () => {
  it("leaves the unsaved change on the page, says so, and saving asks", async () => {
    const { stored } = setup();
    const { app, user } = await openEditing();
    await deleteStock(user);
    saveElsewhere(stored);
    await readAgain(app);
    expect(newerNotice()).not.toBeNull();
    expect(screen.queryByRole("article", { name: "Stock" })).toBeNull();

    await submitSave(user);
    const conflict = await screen.findByRole("dialog", {
      name: "Someone else saved this dashboard",
    });
    expect(within(conflict).getByText("Panel “Stock” removed")).toBeTruthy();
    expect(latest(stored).model.title).toBe("Main by Anna");
    await user.click(
      within(conflict).getByRole("button", { name: "Save mine as the newest version" }),
    );
    await waitFor(() => expect(stored.versions).toHaveLength(3));
    await waitFor(() => expect(newerNotice()).toBeNull());
    expect(screen.getByRole("button", { name: "Save dashboard" })).toHaveProperty("disabled", true);
  });

  it("goes on in the newer version, still editing, while nothing is changed", async () => {
    const { stored } = setup();
    const { app } = await openEditing();
    saveElsewhere(stored);
    await readAgain(app);
    expect(await screen.findByRole("heading", { level: 1, name: "Main by Anna" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Finish editing" })).toBeTruthy();
    expect(newerNotice()).toBeNull();
  });

  it("shows the newest version once the change is discarded", async () => {
    const { stored } = setup();
    const { app, user } = await openEditing();
    await deleteStock(user);
    saveElsewhere(stored);
    await readAgain(app);
    await user.click(screen.getByRole("button", { name: "Finish editing" }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Discard" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Main by Anna" })).toBeTruthy();
    expect(screen.getByRole("article", { name: "Stock" })).toBeTruthy();
  });

  it("brings a draft kept from before a reload back on the version it was made on", async () => {
    const { stored } = setup();
    const base = latest(stored).model;
    const mine = { ...base, panels: base.panels.slice(0, 1) };
    writeDraft(OWNER, "d-main", { version: 1, model: mine, base });
    saveElsewhere(stored);
    const { user } = renderApp("/dashboards/d-main");
    await waitFor(() => expect(newerNotice()).not.toBeNull());
    expect(screen.getByRole("article", { name: "Orders" })).toBeTruthy();
    expect(screen.queryByRole("article", { name: "Stock" })).toBeNull();
    await submitSave(user);
    expect(
      await screen.findByRole("dialog", { name: "Someone else saved this dashboard" }),
    ).toBeTruthy();
  });
});

describe("a save on its way", () => {
  it("offers no Cancel, and Escape leaves the dialog open, until it is answered", async () => {
    const { server, stored } = setup();
    const { user } = await openEditing();
    await deleteStock(user);
    const release = server.holdNext(PATH);
    const dialog = await submitSave(user);
    expect(within(dialog).getByRole("button", { name: "Cancel" })).toHaveProperty("disabled", true);
    expect(within(dialog).getByRole("button", { name: "Close" })).toHaveProperty("disabled", true);
    await user.keyboard("{Escape}");
    expect(screen.getByRole("dialog", { name: "Save dashboard" })).toBe(dialog);
    release();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(stored.versions).toHaveLength(2);
  });

  it("says that it is saving, for screen readers too", async () => {
    const { server } = setup();
    const { user } = await openEditing();
    await deleteStock(user);
    await user.click(screen.getByRole("button", { name: "Save dashboard" }));
    const dialog = screen.getByRole("dialog", { name: "Save dashboard" });
    const status = within(dialog).getByRole("status");
    expect(status.textContent).toBe("");
    const release = server.holdNext(PATH);
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(status.textContent).toBe("Saving…");
    release();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("lets go of the dialog when no answer comes, and sends nothing again", async () => {
    const { server } = setup();
    const { user } = await openEditing();
    await deleteStock(user);
    vi.useFakeTimers({ shouldAdvanceTime: true });
    server.holdNext(PATH);
    const dialog = await submitSave(user);
    await pass(10_000);
    expect(within(dialog).queryByText(LATE)).toBeNull();
    expect(within(dialog).getByRole("button", { name: "Cancel" })).toHaveProperty("disabled", true);
    await pass(6_000);
    expect(within(dialog).getByRole("status").textContent).toBe(LATE);
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByRole("article", { name: "Stock" })).toBeNull();
    await pass(60_000);
    expect(savesOf(server)).toBe(1);
  });

  it("keeps what was changed since when the late answer comes after all", async () => {
    const { server, stored } = setup();
    const { user } = await openEditing();
    await deleteStock(user);
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const release = server.holdNext(PATH);
    const dialog = await submitSave(user);
    await pass(16_000);
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    within(screen.getByRole("article", { name: "Orders" }))
      .getByRole("button", { name: "Panel menu of “Orders”" })
      .focus();
    await user.keyboard("{Delete}");
    await waitFor(() => expect(screen.queryByRole("article", { name: "Orders" })).toBeNull());
    release();
    await waitFor(() => expect(stored.versions).toHaveLength(2));
    // The change counts against the version just stored: saving it asks nobody.
    await waitFor(() => expect(readDraft(OWNER, "d-main")?.version).toBe(2));
    expect(newerNotice()).toBeNull();
    expect(screen.queryByRole("article", { name: "Orders" })).toBeNull();
    await submitSave(user);
    await waitFor(() => expect(stored.versions).toHaveLength(3));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(latest(stored).model.panels).toEqual([]);
  });

  it("does not conflict with its own earlier save, whichever is answered first", async () => {
    const { server, stored } = setup();
    const { user } = await openEditing();
    await deleteStock(user);
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const first = server.holdNext(PATH);
    const dialog = await submitSave(user);
    await pass(16_000);
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    within(screen.getByRole("article", { name: "Orders" }))
      .getByRole("button", { name: "Panel menu of “Orders”" })
      .focus();
    await user.keyboard("{Delete}");
    await waitFor(() => expect(screen.queryByRole("article", { name: "Orders" })).toBeNull());
    const second = server.holdNext(PATH);
    await submitSave(user);
    first();
    await waitFor(() => expect(readDraft(OWNER, "d-main")?.version).toBe(2));
    expect(screen.getByRole("dialog", { name: "Save dashboard" })).toBeTruthy();
    second();
    await waitFor(() => expect(stored.versions).toHaveLength(3));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(latest(stored).model.panels).toEqual([]);
  });

  it("leaves another dialog open when the late answer comes", async () => {
    const { server, stored } = setup();
    const { user } = await openEditing();
    await deleteStock(user);
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const release = server.holdNext(PATH);
    const dialog = await submitSave(user);
    await pass(16_000);
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await user.click(screen.getByRole("button", { name: "Finish editing" }));
    const other = screen.getByRole("dialog");
    release();
    await waitFor(() => expect(stored.versions).toHaveLength(2));
    await waitFor(() => expect(readDraft(OWNER, "d-main")?.version).toBe(2));
    expect(screen.getByRole("dialog")).toBe(other);
  });

  it("leaves the settings page open, with nothing unsaved, when the late answer comes", async () => {
    const { server, stored } = setup();
    const { app, user, location } = await openEditing();
    await deleteStock(user);
    await act(() =>
      app.router.navigate({
        to: "/dashboards/$dashboardId/settings",
        params: { dashboardId: "d-main" },
      }),
    );
    const title = await screen.findByRole("textbox", { name: "Title" });
    await user.clear(title);
    await user.paste("Main again");
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const release = server.holdNext(PATH);
    await user.click(screen.getByRole("button", { name: "Save…" }));
    const dialog = screen.getByRole("dialog", { name: "Save dashboard" });
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await pass(16_000);
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    release();
    await waitFor(() => expect(stored.versions).toHaveLength(2));
    await waitFor(() => expect(readDraft(OWNER, "d-main")?.version).toBe(2));
    expect(location().pathname).toBe("/dashboards/d-main/settings");
    expect(title).toHaveProperty("value", "Main again");
    // Leaving asks nothing: what the page holds is what was stored.
    void app.router.navigate({ to: "/dashboards" });
    await waitFor(() => expect(location().pathname).toBe("/dashboards"));
  });

  it("fails at once without a connection, and nothing is sent after Cancel", async () => {
    const { server, stored } = setup();
    const { user } = await openEditing();
    await deleteStock(user);
    server.state.offline = true;
    const dialog = await submitSave(user);
    expect(await within(dialog).findByRole("alert")).toBeTruthy();
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    server.state.offline = false;
    await act(async () => {
      window.dispatchEvent(new Event("online"));
    });
    expect(stored.versions).toHaveLength(1);
    expect(screen.queryByRole("article", { name: "Stock" })).toBeNull();
    expect(screen.getByRole("button", { name: "Save dashboard" })).toHaveProperty(
      "disabled",
      false,
    );
  });
});

describe("a read that fails after the first", () => {
  it("leaves the dashboard being edited on the page", async () => {
    const { server } = setup();
    const { app, user } = await openEditing();
    await deleteStock(user);
    server.failNext(PATH, 500, "internal", "GET");
    await readAgain(app);
    expect(screen.getByRole("article", { name: "Orders" })).toBeTruthy();
    expect(screen.queryByText("The dashboard could not be loaded")).toBeNull();
    expect(screen.queryByRole("article", { name: "Stock" })).toBeNull();
  });

  it("goes on with the saved version when reading it after the save fails", async () => {
    const { server, stored } = setup();
    const { user } = await openEditing();
    await deleteStock(user);
    server.failNext(PATH, 500, "internal", "GET");
    await submitSave(user);
    await waitFor(() => expect(stored.versions).toHaveLength(2));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.getByRole("article", { name: "Orders" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Save dashboard" })).toHaveProperty("disabled", true);
  });

  it("does not bring back a dashboard that was closed to the person", async () => {
    const { server } = setup();
    const { app } = renderApp("/dashboards/d-main");
    await screen.findByRole("article", { name: "Orders" });
    server.failNext(PATH, 403, "forbidden", "GET");
    await readAgain(app);
    await screen.findByText("The dashboard could not be loaded");
    server.failNext(PATH, 500, "internal", "GET");
    await readAgain(app);
    expect(screen.queryByRole("article", { name: "Orders" })).toBeNull();
    expect(screen.getByText("The dashboard could not be loaded")).toBeTruthy();
  });

  it("brings unsaved work back when the dashboard opens to the person again", async () => {
    const { server, stored } = setup();
    const { app, user } = await openEditing();
    await deleteStock(user);
    server.failNext(PATH, 403, "forbidden", "GET");
    await readAgain(app);
    await screen.findByText("The dashboard could not be loaded");
    saveElsewhere(stored);
    await readAgain(app);
    expect(await screen.findByRole("article", { name: "Orders" })).toBeTruthy();
    await waitFor(() => expect(newerNotice()).not.toBeNull());
    expect(screen.queryByRole("article", { name: "Stock" })).toBeNull();
  });

  it("offers to try again when the first read fails", async () => {
    const { server } = setup();
    server.failNext(PATH, 500, "internal", "GET");
    const { user } = renderApp("/dashboards/d-main");
    await user.click(await screen.findByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("article", { name: "Orders" })).toBeTruthy();
  });

  it("leaves the list of versions on the page", async () => {
    const { server, stored } = setup();
    latest(stored).message = "First one";
    const { app } = renderApp("/dashboards/d-main/versions");
    await screen.findByText("First one");
    server.state.offline = true;
    await readAgain(app);
    expect(screen.getByText("First one")).toBeTruthy();
  });
});

describe("a draft kept from before a reload", () => {
  const LOST = /Your unsaved changes could not be brought back/;

  it("goes when its save arrived meanwhile", async () => {
    const { stored } = setup();
    const base = latest(stored).model;
    const mine = { ...base, panels: base.panels.slice(0, 1) };
    writeDraft(OWNER, "d-main", { version: 1, model: mine, base });
    stored.versions.push({ ...latest(stored), version: 2, model: mine });
    renderApp("/dashboards/d-main");
    await screen.findByRole("article", { name: "Orders" });
    await waitFor(() => expect(readDraft(OWNER, "d-main")).toBeNull());
    expect(newerNotice()).toBeNull();
    expect(screen.queryByText(LOST)).toBeNull();
  });

  it("says once that it cannot come back without what it was made on", async () => {
    const { stored } = setup();
    const base = latest(stored).model;
    writeDraft(OWNER, "d-main", { version: 1, model: { ...base, panels: [] } });
    saveElsewhere(stored);
    const { app } = renderApp("/dashboards/d-main");
    expect(await screen.findByText(LOST)).toBeTruthy();
    await waitFor(() => expect(readDraft(OWNER, "d-main")).toBeNull());
    act(() => dismissToast());
    await readAgain(app);
    expect(screen.queryByText(LOST)).toBeNull();
  });

  it("says nothing about edit mode without a change", async () => {
    const { stored } = setup();
    writeDraft(OWNER, "d-main", { version: 1, model: latest(stored).model, unchanged: true });
    saveElsewhere(stored);
    renderApp("/dashboards/d-main");
    await screen.findByRole("article", { name: "Orders" });
    await waitFor(() => expect(readDraft(OWNER, "d-main")).toBeNull());
    expect(screen.queryByText(LOST)).toBeNull();
  });
});

describe("Undo after a save", () => {
  it("brings a deleted panel back as an unsaved change", async () => {
    const { stored } = setup();
    const { user } = await openEditing();
    await deleteStock(user);
    await submitSave(user);
    await waitFor(() => expect(stored.versions).toHaveLength(2));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await user.click(screen.getByRole("button", { name: "Undo" }));
    expect(await screen.findByRole("article", { name: "Stock" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Save dashboard" })).toHaveProperty(
      "disabled",
      false,
    );
  });

  it("is withdrawn when the dashboard is left", async () => {
    setup();
    const { app, user } = await openEditing();
    await deleteStock(user);
    expect(screen.getByRole("button", { name: "Undo" })).toBeTruthy();
    void app.router.navigate({ to: "/dashboards" });
    await user.click(await screen.findByRole("button", { name: "Leave" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Undo" })).toBeNull());
  });
});

describe("a new variable", () => {
  it("gets a name no other variable has", async () => {
    const { stored } = setup();
    latest(stored).model = {
      ...latest(stored).model,
      variables: [{ name: "var2", type: "custom", options: ["a"] }],
    };
    const { user } = renderApp("/dashboards/d-main/settings?section=variables");
    const section = await screen.findByRole("region", { name: "Variables" });
    await user.click(within(section).getByRole("button", { name: "Add variable" }));
    const names = within(section)
      .getAllByRole("textbox", { name: "Name" })
      .map((field) => (field as HTMLInputElement).value);
    expect(names).toEqual(["var2", "var3"]);
  });
});
