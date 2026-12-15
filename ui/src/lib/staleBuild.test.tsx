import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ErrorPage } from "../pages/StatusPages";
import { expectConsoleOutput } from "../test/console";
import { installFakeServer } from "../test/fakeServer";
import {
  installStaleBuildReload,
  isStaleBuildError,
  RELOAD_MARK,
  RELOAD_WINDOW_MS,
  reloadForNewBuild,
} from "./staleBuild";

const CHROMIUM =
  "Failed to fetch dynamically imported module: https://kalzit.test/assets/A-1a2b.js";

function memoryStorage(): Pick<Storage, "getItem" | "setItem"> & { values: Map<string, string> } {
  const values = new Map<string, string>();
  return {
    values,
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => void values.set(key, value),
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

  function renderFailing(error: Error) {
    const root = createRootRoute({ component: Outlet, errorComponent: ErrorPage });
    const page = createRoute({
      getParentRoute: () => root,
      path: "/",
      component: () => {
        throw error;
      },
    });
    const router = createRouter({
      routeTree: root.addChildren([page]),
      history: createMemoryHistory({ initialEntries: ["/"] }),
    });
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

  it("keeps the usual error page with Try again for every other failure", async () => {
    renderFailing(new Error("boom"));
    expect(await screen.findByRole("button", { name: "Try again" })).toBeTruthy();
    expect(reload).not.toHaveBeenCalled();
    expectConsoleOutput(/boom/, /Error in route match/);
  });
});
