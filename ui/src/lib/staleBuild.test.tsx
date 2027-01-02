import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
  useBlocker,
} from "@tanstack/react-router";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ErrorPage, LEAVING_MS } from "../pages/StatusPages";
import { expectConsoleOutput } from "../test/console";
import { installFakeServer } from "../test/fakeServer";
import {
  hasUnsavedChanges,
  installStaleBuildReload,
  isStaleBuildError,
  RELOAD_MARK,
  RELOAD_WINDOW_MS,
  reloadForNewBuild,
  watchLeaving,
} from "./staleBuild";

const CHROMIUM =
  "Failed to fetch dynamically imported module: https://kalzit.test/assets/A-1a2b.js";

function memoryStorage(): Pick<Storage, "getItem" | "setItem" | "removeItem"> & {
  values: Map<string, string>;
} {
  const values = new Map<string, string>();
  return {
    values,
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => void values.set(key, value),
    removeItem: (key) => void values.delete(key),
  };
}

describe("a file of an older build", () => {
  it("is recognised in the words of each browser, Vite's preload and a wrapped cause", () => {
    expect(isStaleBuildError(new TypeError(CHROMIUM))).toBe(true);
    expect(isStaleBuildError(new TypeError("error loading dynamically imported module: x"))).toBe(
      true,
    );
    expect(isStaleBuildError(new TypeError("Importing a module script failed."))).toBe(true);
    expect(isStaleBuildError(new Error("Unable to preload CSS for /assets/B-3c4d.css"))).toBe(true);
    expect(isStaleBuildError(new Error("wrapped", { cause: new TypeError(CHROMIUM) }))).toBe(true);
    expect(isStaleBuildError(new Error("Request failed"))).toBe(false);
    expect(isStaleBuildError(undefined)).toBe(false);
    expect(isStaleBuildError("Failed to fetch dynamically imported module")).toBe(false);
  });

  it("reloads once, and not again while that reload is recent", () => {
    const storage = memoryStorage();
    const reload = vi.fn();
    let now = 1_000_000;
    const deps = { storage, reload, now: () => now };
    expect(reloadForNewBuild(new TypeError(CHROMIUM), deps)).toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(storage.values.get(RELOAD_MARK)).toBe(String(now));
    // The new index came, and the file is still missing: no loop.
    now += 5_000;
    expect(reloadForNewBuild(new TypeError(CHROMIUM), deps)).toBe(false);
    expect(reload).toHaveBeenCalledTimes(1);
    // A later update in the same tab reloads again.
    now += RELOAD_WINDOW_MS;
    expect(reloadForNewBuild(new TypeError(CHROMIUM), deps)).toBe(true);
    expect(reload).toHaveBeenCalledTimes(2);
  });

  it("counts the router's own reload for the same import as the one reload", () => {
    const storage = memoryStorage();
    storage.setItem(`tanstack_router_reload:${CHROMIUM}`, "1");
    const reload = vi.fn();
    expect(reloadForNewBuild(new TypeError(CHROMIUM), { storage, reload })).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });

  it("never reloads without storage for the guard", () => {
    const reload = vi.fn();
    expect(reloadForNewBuild(new TypeError(CHROMIUM), { storage: undefined, reload })).toBe(false);
    const throwing = {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => undefined,
      removeItem: () => undefined,
    };
    expect(reloadForNewBuild(new TypeError(CHROMIUM), { storage: throwing, reload })).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });

  it("reloads on Vite's preload error during a navigation, not on a hover preload", () => {
    const target = new EventTarget();
    const storage = memoryStorage();
    const reload = vi.fn();
    let navigating = false;
    installStaleBuildReload(() => navigating, target as unknown as Window, { storage, reload });
    const fire = () => {
      const event = new Event("vite:preloadError", { cancelable: true });
      Object.assign(event, { payload: new TypeError(CHROMIUM) });
      target.dispatchEvent(event);
      return event.defaultPrevented;
    };
    // A preload under the pointer: the import fails as usual, nothing reloads.
    expect(fire()).toBe(false);
    expect(reload).not.toHaveBeenCalled();
    navigating = true;
    expect(fire()).toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);
    // Held back by the guard: the import fails and the error page takes over.
    expect(fire()).toBe(false);
    expect(reload).toHaveBeenCalledTimes(1);
  });
});

describe("a page being left for another address", () => {
  const MARK = `tanstack_router_reload:${CHROMIUM}`;
  const target = new EventTarget();
  const reload = vi.fn();
  const storage = memoryStorage();
  let stay = () => {};

  beforeEach(() => {
    sessionStorage.clear();
    storage.values.clear();
    reload.mockReset();
    stay = watchLeaving(target as unknown as Window);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    stay();
    sessionStorage.clear();
  });

  function failingPreload(): boolean {
    const page = new EventTarget();
    installStaleBuildReload(() => true, page as unknown as Window, { storage, reload });
    const event = new Event("vite:preloadError", { cancelable: true });
    Object.assign(event, { payload: new TypeError(CHROMIUM) });
    page.dispatchEvent(event);
    return event.defaultPrevented;
  }

  it("does not reload without a connection, nor lets the router do it (SHELL-2)", () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    expect(failingPreload()).toBe(false);
    expect(reloadForNewBuild(new TypeError(CHROMIUM), { storage, reload })).toBe(false);
    expect(reload).not.toHaveBeenCalled();
    expect(sessionStorage.getItem(MARK)).toBe("1");
  });

  it("does not reload for code the browser stopped loading, nor lets the router do it", () => {
    target.dispatchEvent(new Event("beforeunload"));
    expect(failingPreload()).toBe(false);
    expect(reloadForNewBuild(new TypeError(CHROMIUM), { storage, reload })).toBe(false);
    expect(reload).not.toHaveBeenCalled();
    // The router's lazy pages reload only while this mark is missing.
    expect(sessionStorage.getItem(MARK)).toBe("1");
  });

  it("leaves no mark for the next page", () => {
    target.dispatchEvent(new Event("beforeunload"));
    failingPreload();
    target.dispatchEvent(new Event("pagehide"));
    expect(sessionStorage.getItem(MARK)).toBeNull();
  });

  it("keeps a mark the router set itself", () => {
    sessionStorage.setItem(MARK, "1");
    target.dispatchEvent(new Event("beforeunload"));
    failingPreload();
    target.dispatchEvent(new Event("pagehide"));
    expect(sessionStorage.getItem(MARK)).toBe("1");
  });

  it("reloads for a new build again once the person stayed", () => {
    target.dispatchEvent(new Event("beforeunload"));
    failingPreload();
    stay();
    expect(sessionStorage.getItem(MARK)).toBeNull();
    expect(failingPreload()).toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);
  });
});

/**
 * A page holding unsaved changes when `dirty` is set: its guard asks before a reload, and lets
 * moves inside the app through, as a page with a part of its own that loads later does.
 */
function Guarded({ dirty }: { dirty: boolean }) {
  useBlocker({ shouldBlockFn: () => false, enableBeforeUnload: () => dirty });
  return <Outlet />;
}

describe("unsaved changes", () => {
  it("are what a leave guard would ask about before a reload", () => {
    const history = (...guards: { enableBeforeUnload?: (() => boolean) | boolean }[]) => ({
      _getBlockers: () => guards,
    });
    expect(hasUnsavedChanges(history())).toBe(false);
    expect(hasUnsavedChanges(history({}, { enableBeforeUnload: false }))).toBe(false);
    expect(hasUnsavedChanges(history({ enableBeforeUnload: () => false }))).toBe(false);
    expect(hasUnsavedChanges(history({ enableBeforeUnload: true }))).toBe(true);
    expect(hasUnsavedChanges(history({}, { enableBeforeUnload: () => true }))).toBe(true);
    const broken = {
      enableBeforeUnload: () => {
        throw new Error("gone");
      },
    };
    expect(hasUnsavedChanges(history(broken))).toBe(true);
  });
});

describe("the error page for a page whose code is gone", () => {
  const reload = vi.fn();
  const location = window.location;

  beforeEach(() => {
    installFakeServer();
    sessionStorage.clear();
    reload.mockReset();
    Object.defineProperty(window, "location", {
      configurable: true,
      value: { ...location, reload },
    });
  });

  afterEach(() => {
    Object.defineProperty(window, "location", { configurable: true, value: location });
    sessionStorage.clear();
  });

  function renderFailing(error: Error, dirty = false) {
    const root = createRootRoute({
      component: () => <Guarded dirty={dirty} />,
      errorComponent: ErrorPage,
    });
    // The page is open first, so its guard is in place; the next page's code is gone.
    const start = createRoute({
      getParentRoute: () => root,
      path: "/",
      component: () => <p>Start</p>,
    });
    const page = createRoute({
      getParentRoute: () => root,
      path: "/broken",
      component: () => {
        throw error;
      },
    });
    const router = createRouter({
      routeTree: root.addChildren([start, page]),
      history: createMemoryHistory({ initialEntries: ["/"] }),
    });
    void router.load().then(() => router.navigate({ to: "/broken" as "/" }));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return render(
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );
  }

  it("reloads once and shows nothing meanwhile", async () => {
    const view = renderFailing(new TypeError(CHROMIUM));
    await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    expect(view.container.textContent).toBe("");
    expect(sessionStorage.getItem(RELOAD_MARK)).not.toBeNull();
    expectConsoleOutput(/dynamically imported module/, /Error in route match/);
  });

  it("says that the server was updated and offers Reload when the reload did not help", async () => {
    sessionStorage.setItem(RELOAD_MARK, String(Date.now()));
    renderFailing(new TypeError(CHROMIUM));
    const button = await screen.findByRole("button", { name: "Reload" });
    expect(screen.getByRole("alert").textContent).toContain("This tab is older than the server");
    expect(reload).not.toHaveBeenCalled();
    await userEvent.click(button);
    expect(reload).toHaveBeenCalledTimes(1);
    expectConsoleOutput(/dynamically imported module/, /Error in route match/);
  });

  it("does not call off the way to another address, and says what failed if that takes long", async () => {
    const target = new EventTarget();
    const stay = watchLeaving(target as unknown as Window);
    target.dispatchEvent(new Event("beforeunload"));
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const view = renderFailing(new TypeError(CHROMIUM));
      await vi.waitFor(() => expect(view.container.textContent).toBe(""));
      await vi.advanceTimersByTimeAsync(LEAVING_MS + 1_000);
      expect(await screen.findByRole("button", { name: "Reload" })).toBeTruthy();
      expect(reload).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
      stay();
    }
    expectConsoleOutput(/dynamically imported module/, /Error in route match/);
  });

  it("never reloads a page with unsaved changes by itself: the button leaves it to the person", async () => {
    renderFailing(new TypeError(CHROMIUM), true);
    const button = await screen.findByRole("button", { name: "Reload" });
    expect(reload).not.toHaveBeenCalled();
    expect(sessionStorage.getItem(RELOAD_MARK)).toBeNull();
    await userEvent.click(button);
    expect(reload).toHaveBeenCalledTimes(1);
    expectConsoleOutput(/dynamically imported module/, /Error in route match/);
  });

  it("keeps the usual error page with Try again for every other failure", async () => {
    renderFailing(new Error("boom"));
    expect(await screen.findByRole("button", { name: "Try again" })).toBeTruthy();
    expect(reload).not.toHaveBeenCalled();
    expectConsoleOutput(/boom/, /Error in route match/);
  });
});
