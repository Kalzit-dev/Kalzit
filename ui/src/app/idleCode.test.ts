import { QueryClient } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type Me, meQuery } from "../api/auth";
import { orgQuery } from "../api/orgs";
import { TEST_USER } from "../test/fakeServer";
import { loadCodeWhenIdle, QUIET_MS } from "./idleCode";
import type { AppRouter } from "./router";

/** A router that notes which address's code is asked for. */
function fakeRouter(load: (path: string) => Promise<void> = async () => {}) {
  const listeners = new Map<string, () => void>();
  const asked: string[] = [];
  const router = {
    subscribe: (event: string, listener: () => void) => {
      listeners.set(event, listener);
      return () => listeners.delete(event);
    },
    getMatchedRoutes: (path: string) => [[path]],
    loadRouteChunk: (path: string) => {
      asked.push(path);
      return load(path);
    },
  } as unknown as AppRouter;
  return {
    router,
    asked,
    leave: () => listeners.get("onBeforeNavigate")?.(),
    resolve: () => listeners.get("onResolved")?.(),
  };
}

function signedIn(permissions: string[]) {
  const client = new QueryClient();
  const me = {
    ...TEST_USER,
    isServerAdmin: false,
    orgs: [{ id: "o1", name: "Org", role: "viewer" }],
  } as unknown as Me;
  client.setQueryData(meQuery.queryKey, me);
  client.setQueryData(orgQuery("o1").queryKey, {
    id: "o1",
    name: "Org",
    role: "viewer",
    permissions,
  });
  return client;
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("the areas' code in idle time", () => {
  it("waits until the first page stands, then loads what the person's rights lead to, once", async () => {
    const { router, asked, resolve } = fakeRouter();
    loadCodeWhenIdle(router, signedIn(["dashboards:read", "alerts:read"]));
    await vi.advanceTimersByTimeAsync(10_000);
    expect(asked).toEqual([]);
    resolve();
    await vi.advanceTimersByTimeAsync(QUIET_MS - 1);
    expect(asked).toEqual([]);
    await vi.advanceTimersByTimeAsync(60_000);
    const all = ["/dashboards", "/dashboards/any", "/alerting", "/account/profile"];
    expect(asked).toEqual(all);
    resolve();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(asked).toEqual(all);
  });

  it("waits while someone opens another page", async () => {
    let arrive = () => {};
    const { router, asked, leave, resolve } = fakeRouter(
      () =>
        new Promise((done) => {
          arrive = done;
        }),
    );
    loadCodeWhenIdle(router, signedIn([]));
    resolve();
    await vi.advanceTimersByTimeAsync(QUIET_MS + 10_000);
    expect(asked).toEqual(["/dashboards"]);
    leave();
    arrive();
    await vi.advanceTimersByTimeAsync(QUIET_MS - 1);
    expect(asked).toEqual(["/dashboards"]);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(asked).toEqual(["/dashboards", "/dashboards/any"]);
  });

  it("loads nothing before someone signed in, and begins then", async () => {
    const { router, asked, resolve } = fakeRouter();
    const client = new QueryClient();
    loadCodeWhenIdle(router, client);
    resolve();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(asked).toEqual([]);
    for (const [key, data] of signedIn([]).getQueriesData({})) client.setQueryData(key, data);
    resolve();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(asked).toContain("/dashboards");
  });

  it("stops at the first file that cannot be loaded, without a word", async () => {
    const { router, asked, resolve } = fakeRouter(() => Promise.reject(new Error("offline")));
    loadCodeWhenIdle(router, signedIn([]));
    resolve();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(asked).toEqual(["/dashboards"]);
  });

  it("leaves it to the visits where the browser saves data", async () => {
    vi.stubGlobal("navigator", { connection: { saveData: true } });
    const { router, asked, resolve } = fakeRouter();
    loadCodeWhenIdle(router, signedIn([]));
    resolve();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(asked).toEqual([]);
  });
});
