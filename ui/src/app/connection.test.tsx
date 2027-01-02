import { onlineManager, type QueryClient } from "@tanstack/react-query";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { forgetAccountData, forgetSessionData, type Me } from "../api/auth";
import { ApiError } from "../api/client";
import { GRANTED_ENTRIES, NAV_ITEMS } from "../features/nav";
import { currentOrgOf, switchOrg } from "../org/useOrg";
import { expectConsoleOutput } from "../test/console";
import { failWhile } from "../test/failWhile";
import { installFakeServer, TEST_USER } from "../test/fakeServer";
import { renderApp } from "../test/renderApp";
import { getTheme } from "../theme/theme";
import { createApp, DATA_AFTER_SESSION_MS } from "./app";

/**
 * The app while the connection, the server or another tab gets in the way (bug hunt 0.9.2, the
 * ids are those of its findings). The same in a browser: e2e/connection.spec.ts.
 */

// In braces: what `act` returns must not be awaited, or later updates count as outside of it.
afterEach(() => {
  act(() => onlineManager.setOnline(true));
});

const TWO_ORGS: Me = {
  ...TEST_USER,
  isServerAdmin: false,
  orgs: [
    { id: "o1", name: "First", role: "editor" },
    { id: "o2", name: "Second", role: "editor" },
  ],
};

describe("while the browser says it is offline (SHELL-1)", () => {
  it("sends a change at once, and not again once the connection is back", async () => {
    const { queryClient } = createApp({ retry: false });
    onlineManager.setOnline(false);
    const send = vi.fn(() => Promise.reject(new ApiError("network", 0, "offline")));
    const change = queryClient.getMutationCache().build(queryClient, { mutationFn: send });
    await expect(change.execute(undefined)).rejects.toThrow("offline");
    onlineManager.setOnline(true);
    await queryClient.resumePausedMutations();
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("asks a server that can be reached all the same", async () => {
    installFakeServer({ signedIn: true });
    onlineManager.setOnline(false);
    renderApp("/dashboards");
    expect(await screen.findByRole("heading", { level: 1, name: "Dashboards" })).toBeTruthy();
  });

  it("reads what is on screen again when the connection is back", async () => {
    const server = installFakeServer({ signedIn: true });
    const { app } = renderApp("/dashboards");
    await screen.findByRole("heading", { level: 1, name: "Dashboards" });
    await waitFor(() => expect(app.queryClient.isFetching()).toBe(0));
    act(() => onlineManager.setOnline(false));
    const before = server.calls.length;
    act(() => onlineManager.setOnline(true));
    await waitFor(() => expect(server.calls.length).toBeGreaterThan(before));
  });
});

describe("a page opened while the server does not answer (SHELL-2, SHELL-4)", () => {
  it("keeps the app's frame, says so, and loads on another try", async () => {
    installFakeServer({ signedIn: true });
    const { app, user, location } = renderApp("/dashboards");
    await screen.findByRole("heading", { level: 1, name: "Dashboards" });
    await waitFor(() => expect(app.queryClient.isFetching()).toBe(0));
    const outage = failWhile(/./, 503, "busy");
    const nav = screen.getByRole("navigation", { name: "Main navigation" });
    await user.click(within(nav).getByRole("link", { name: "Data sources" }));
    await waitFor(() => expect(location().pathname).toBe("/data-sources"));
    const [retry] = await screen.findAllByRole("button", { name: "Try again" });
    expect(screen.queryByText("Kalzit could not load")).toBeNull();
    expect(screen.getByRole("navigation", { name: "Main navigation" })).toBeTruthy();
    outage.mend();
    if (retry !== undefined) await user.click(retry);
    expect(await screen.findByRole("heading", { level: 1, name: "Data sources" })).toBeTruthy();
  });

  it("still shows the error page to someone it does not know yet", async () => {
    expectConsoleOutput(/ApiError: internal/, /Error in route match/);
    installFakeServer({ signedIn: true });
    failWhile(/\/api\/me$/);
    renderApp("/dashboards");
    expect(await screen.findByText("Kalzit could not load")).toBeTruthy();
  });
});

describe("what a page held when its session is over", () => {
  it.each([
    { when: "signing out", letGo: (client: QueryClient) => forgetAccountData(client, "u1") },
    { when: "the session ended, or another account came", letGo: forgetSessionData },
  ])("is let go of: $when", async ({ letGo }) => {
    const { queryClient } = createApp({ retry: false });
    const mutations = queryClient.getMutationCache();
    const scope = { id: "one by one" };
    let answer = () => {};
    const first = mutations.build(queryClient, {
      scope,
      mutationFn: () =>
        new Promise<void>((done) => {
          answer = done;
        }),
    });
    const later = vi.fn(() => Promise.resolve());
    const second = mutations.build(queryClient, { scope, mutationFn: later });
    const sent = first.execute(undefined);
    void second.execute(undefined);
    await waitFor(() => expect(second.state.isPaused).toBe(true));
    queryClient.setQueryData(["orgs", "o1"], { name: "First" });

    letGo(queryClient);
    expect(mutations.getAll()).toEqual([]);
    expect(queryClient.getQueryData(["orgs", "o1"])).toBeUndefined();
    answer();
    await sent;
    expect(later).not.toHaveBeenCalled();
  });
});

it("lets go of the session's data once it ended and the page has left", async () => {
  const server = installFakeServer({ signedIn: true });
  const { app } = renderApp("/dashboards");
  await screen.findByRole("heading", { level: 1, name: "Dashboards" });
  const areas = () =>
    app.queryClient
      .getQueryCache()
      .getAll()
      .map((query) => query.queryKey[0]);
  expect(areas()).toContain("dashboards");
  server.state.signedIn = false;
  await act(() => app.queryClient.invalidateQueries());
  await screen.findByText("Your session has expired.");
  await waitFor(() => expect(areas()).not.toContain("dashboards"));
});

it("lets go of it after a while too when a question keeps the page open", async () => {
  const server = installFakeServer({ signedIn: true });
  const { app } = renderApp("/dashboards");
  await screen.findByRole("heading", { level: 1, name: "Dashboards" });
  await waitFor(() => expect(app.queryClient.isFetching()).toBe(0));
  const asked = vi.fn(() => Promise.resolve(true));
  const release = app.router.history.block({ blockerFn: asked, enableBeforeUnload: false });
  const held = () => app.queryClient.getQueryCache().findAll({ queryKey: ["dashboards"] });
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try {
    server.state.signedIn = false;
    const readAgain = () =>
      act(async () => {
        void app.queryClient.invalidateQueries({ queryKey: ["dashboards"] });
        await vi.advanceTimersByTimeAsync(1000);
      });
    await readAgain();
    await readAgain();
    // Once, not with every read the page repeats by itself.
    expect(asked).toHaveBeenCalledTimes(1);
    const shown = held().filter((query) => query.state.data !== undefined);
    expect(shown.length).toBeGreaterThan(0);
    await act(() => vi.advanceTimersByTimeAsync(DATA_AFTER_SESSION_MS));
    expect(held().filter((query) => query.state.data !== undefined)).toEqual([]);
  } finally {
    vi.useRealTimers();
    release();
  }
});

describe("the organization of a tab (SHELL-24, SHELL-10)", () => {
  const key = `kalzit.org.${TWO_ORGS.id}`;

  function stubAssign() {
    const assign = vi.fn();
    vi.stubGlobal("location", { ...window.location, assign });
    return assign;
  }

  it("stays when another tab switches, also after a reload", () => {
    expect(currentOrgOf(TWO_ORGS)?.id).toBe("o1");
    window.localStorage.setItem(key, "o2");
    expect(currentOrgOf(TWO_ORGS)?.id).toBe("o1");
    // A new tab starts with the last choice.
    window.sessionStorage.clear();
    expect(currentOrgOf(TWO_ORGS)?.id).toBe("o2");
  });

  it("is where a link opened in a new tab starts: the tab in use names it (1086-3)", async () => {
    installFakeServer({ signedIn: true, user: TWO_ORGS });
    renderApp("/dashboards");
    await screen.findByRole("heading", { level: 1, name: "Dashboards" });
    window.localStorage.setItem(key, "o2");
    window.dispatchEvent(new Event("focus"));
    window.sessionStorage.clear();
    expect(currentOrgOf(TWO_ORGS)?.id).toBe("o1");
  });

  it("changes in the tab that switches, also when the browser stores nothing for good", () => {
    const assign = stubAssign();
    expect(currentOrgOf(TWO_ORGS)?.id).toBe("o1");
    const store = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, k, v) {
      if (this === window.localStorage) throw new DOMException("full", "QuotaExceededError");
      store.call(this, k, v);
    });
    switchOrg(TWO_ORGS, "o2");
    expect(assign).toHaveBeenCalledOnce();
    expect(currentOrgOf(TWO_ORGS)?.id).toBe("o2");
  });

  it("says so, and stays, when nothing can be stored at all", async () => {
    installFakeServer({ signedIn: true, user: TWO_ORGS });
    renderApp("/dashboards");
    await screen.findByRole("heading", { level: 1, name: "Dashboards" });
    const assign = stubAssign();
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    act(() => switchOrg(TWO_ORGS, "o2"));
    expect(assign).not.toHaveBeenCalled();
    expect(await screen.findByText(/^Kalzit could not switch/)).toBeTruthy();
  });
});

describe("two theme changes in a row (SHELL-14)", () => {
  /** Holds each PATCH of the preferences until it is let go. */
  function holdChanges() {
    const answered = globalThis.fetch;
    const waiting: (() => void)[] = [];
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === "PATCH") {
        await new Promise<void>((go) => waiting.push(go));
      }
      return answered(input, init);
    });
    return waiting;
  }

  async function pick(theme: string) {
    fireEvent.keyDown(document.body, { key: "k", ctrlKey: true });
    const dialog = await screen.findByRole("dialog", { name: "Command palette" });
    fireEvent.click(within(dialog).getByRole("option", { name: new RegExp(`^Theme: ${theme}`) }));
  }

  it("keeps the last one while the first is answered, and stores it last", async () => {
    const server = installFakeServer({ signedIn: true });
    renderApp("/dashboards");
    await screen.findByRole("heading", { level: 1, name: "Dashboards" });
    const waiting = holdChanges();
    await pick("Dark");
    await pick("Light");
    expect(getTheme()).toBe("light");
    await waitFor(() => expect(waiting).toHaveLength(1));
    act(() => waiting[0]?.());
    await waitFor(() => expect(waiting).toHaveLength(2));
    expect(getTheme()).toBe("light");
    act(() => waiting[1]?.());
    await waitFor(() => expect(server.state.preferences.theme).toBe("light"));
    expect(getTheme()).toBe("light");
  });
});

it("asks the grant of every entry of the navigation that has one (SHELL-21)", () => {
  const granted = NAV_ITEMS.filter((item) => item.useGranted !== undefined);
  expect(new Set(GRANTED_ENTRIES)).toEqual(new Set(granted));
});
