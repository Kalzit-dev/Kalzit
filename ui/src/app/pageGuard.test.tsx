import { act, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { type Rule, rulesQuery } from "../features/alerting/api";
import { FAKE_STATUS_ON } from "../features/alerting/test/fakeAlerting";
import { emptyModel } from "../features/dashboards/model";
import { addDashboard } from "../features/dashboards/test/fakeDashboards";
import { installFakeServer, TEST_USER } from "../test/fakeServer";
import { renderApp } from "../test/renderApp";
import { PAGE_WAIT_MS } from "./primePage";

const DASHBOARD = "/api/orgs/o1/dashboards/sales";

let stopWatching = () => {};
afterEach(() => stopWatching());

/** Where `text` stands on the page or in its title, with what is around it; null when nowhere. */
function place(text: string): string | null {
  for (const all of [document.title, document.body.textContent ?? ""]) {
    const at = all.indexOf(text);
    if (at >= 0) return all.slice(Math.max(0, at - 40), at + text.length + 40);
  }
  return null;
}

/** Where `text` was first seen, at any moment from now on; null when it never was. */
function watch(text: string): () => string | null {
  let seen = place(text);
  expect(seen).toBeNull();
  const look = () => {
    seen ??= place(text);
  };
  const observer = new MutationObserver(look);
  observer.observe(document, { childList: true, subtree: true, characterData: true });
  stopWatching = () => observer.disconnect();
  return () => {
    look();
    return seen;
  };
}

/** Someone who opened the dashboard, so its answer is in the cache, and is on another page now. */
async function leftDashboard() {
  const server = installFakeServer({
    signedIn: true,
    user: {
      ...TEST_USER,
      isServerAdmin: false,
      orgs: [{ id: "o1", name: "Org", role: "editor" }],
    },
  });
  server.areas.alerting.status = { ...FAKE_STATUS_ON };
  addDashboard(server.areas.dashboards, "sales", emptyModel("Secret sales"));
  const view = renderApp("/dashboards/sales");
  await screen.findByRole("heading", { level: 1, name: "Secret sales" });
  await act(() => view.app.router.navigate({ to: "/reports" }));
  await waitFor(() => expect(place("Secret sales")).toBeNull());
  await waitFor(() => expect(view.app.queryClient.isFetching()).toBe(0));
  expect(view.app.queryClient.getQueryData(["dashboards", "o1", "one", "sales"])).toBeDefined();
  const open = () =>
    void view.app.router.navigate({
      to: "/dashboards/$dashboardId",
      params: { dashboardId: "sales" },
    });
  const asked = () => server.calls.filter((call) => call.path === DASHBOARD).length;
  return { server, open, asked, ...view };
}

/** Lets every answer that is on its way arrive and be drawn. */
const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 50)));

describe("a session that ended while the app was open", () => {
  it("shows nothing of the page when its data answers before the check", async () => {
    const { server, open, asked } = await leftDashboard();
    const seen = watch("Secret sales");
    const before = asked();
    const check = server.holdNext("/api/me");
    open();
    // The data went out with the session still alive and is here; the session ends after it.
    await waitFor(() => expect(asked()).toBe(before + 1));
    await settle();
    expect(seen()).toBeNull();
    server.state.signedIn = false;
    check();
    await screen.findByRole("heading", { name: "Sign in" });
    expect(seen()).toBeNull();
  });

  it("shows nothing of the page when the check answers first", async () => {
    const { server, open } = await leftDashboard();
    const seen = watch("Secret sales");
    const data = server.holdNext(DASHBOARD);
    server.state.signedIn = false;
    open();
    await screen.findByRole("heading", { name: "Sign in" });
    data();
    await settle();
    expect(seen()).toBeNull();
  });
});

describe("a right that was taken while the app was open", () => {
  it("never shows a cached dashboard that is refused before the check answers", async () => {
    const { server, open, asked } = await leftDashboard();
    const seen = watch("Secret sales");
    const before = asked();
    server.areas.dashboards.dashboards = [];
    const check = server.holdNext("/api/me");
    open();
    await waitFor(() => expect(asked()).toBe(before + 1));
    await settle();
    check();
    expect(await screen.findByText("Dashboard not found")).toBeTruthy();
    expect(seen()).toBeNull();
  });

  it("never shows a cached dashboard whose refusal takes longer than the page waits", async () => {
    const { server, open } = await leftDashboard();
    const seen = watch("Secret sales");
    server.areas.dashboards.dashboards = [];
    const data = server.holdNext(DASHBOARD);
    open();
    await act(() => new Promise<void>((resolve) => setTimeout(resolve, 2 * PAGE_WAIT_MS)));
    expect(seen()).toBeNull();
    data();
    expect(await screen.findByText("Dashboard not found")).toBeTruthy();
    expect(seen()).toBeNull();
  });

  it("shows neither a page's frame nor its cached list without the permission for it", async () => {
    const { server, app } = await leftDashboard();
    // In the cache and just answered, so the list would not even be asked for again.
    app.queryClient.setQueryData(rulesQuery("o1").queryKey, [
      { id: "r1", name: "Secret rule", state: "firing", paused: false } as unknown as Rule,
    ]);
    const list = watch("Secret rule");
    server.state.user = {
      ...TEST_USER,
      isServerAdmin: false,
      orgs: [{ id: "o1", name: "Org", role: "nothing" }],
    };
    // The person's permissions answer last.
    const rights = server.holdNext("/api/orgs/o1");
    void app.router.navigate({ to: "/alerting" });
    await settle();
    expect(app.router.state.resolvedLocation?.pathname).not.toBe("/alerting");
    expect(list()).toBeNull();
    rights();
    expect(await screen.findByText("No access to alerting")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "New rule" })).toBeNull();
    expect(list()).toBeNull();
  });
});
