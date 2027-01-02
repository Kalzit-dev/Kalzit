import { act, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { overrideSwitch } from "../../lib/switches";
import { type FakeServer, installFakeServer, TEST_USER } from "../../test/fakeServer";
import { stubPhone } from "../../test/matchMedia";
import { renderApp } from "../../test/renderApp";
import { emptyModel } from "../dashboards/model";
import { addDashboard, addFolder } from "../dashboards/test/fakeDashboards";
import { startBlock } from "./test/fakeStart";

function signedIn(role = "editor", rolePermissions?: Record<string, string[]>): FakeServer {
  const server = installFakeServer({
    signedIn: true,
    user: { ...TEST_USER, isServerAdmin: false, orgs: [{ id: "o1", name: "Shop", role }] },
    ...(rolePermissions === undefined ? {} : { rolePermissions }),
  });
  const { areas } = server;
  addFolder(areas.dashboards, "f1", "Sales");
  addDashboard(areas.dashboards, "d1", emptyModel("Daily business"), { folderId: "f1" });
  addDashboard(areas.dashboards, "d2", emptyModel("Supply chain"));
  return server;
}

const block = (name: string) => screen.findByRole("region", { name });
const links = (region: HTMLElement) =>
  within(region)
    .getAllByRole("link")
    .map((link) => link.textContent);
const blockNames = () =>
  within(screen.getByRole("main"))
    .getAllByRole("heading", { level: 2 })
    .map((heading) => heading.textContent);

beforeEach(() => overrideSwitch("start_blocks", true));

describe("Start made of blocks", () => {
  it("shows only behind its switch", async () => {
    overrideSwitch("start_blocks", false);
    signedIn();
    renderApp("/");
    expect(
      await screen.findByRole("heading", { level: 1, name: "Welcome, Ada Lovelace" }),
    ).toBeTruthy();
  });

  it("greets the person and names the organization", async () => {
    signedIn();
    renderApp("/");
    expect(
      await screen.findByRole("heading", { level: 1, name: "Hello Ada Lovelace" }),
    ).toBeTruthy();
    expect(screen.getByText(/ · Shop$/)).toBeTruthy();
  });

  it("says how something gets into an empty block", async () => {
    signedIn();
    renderApp("/");
    const favorites = await block("Favorites");
    expect(await within(favorites).findByText(/Mark a dashboard with the star/)).toBeTruthy();
    expect(within(favorites).getByRole("link", { name: "All dashboards" })).toBeTruthy();
    expect(
      await within(await block("Recently used")).findByText(/Dashboards you open/),
    ).toBeTruthy();
  });

  it("lists the favorites with their folder, the latest first or by title", async () => {
    const { areas } = signedIn();
    areas.shell.stars.push({ dashboardId: "d1", at: 1 }, { dashboardId: "d2", at: 2 });
    const { view } = renderApp("/");
    await screen.findByRole("link", { name: "Supply chain" });
    const favorites = await block("Favorites");
    expect(links(favorites)).toEqual(["Supply chain", "Daily business"]);
    expect(within(favorites).getByText("Sales")).toBeTruthy();
    view.unmount();

    areas.start.own = [startBlock("favorites", [0, 0, 8, 7], { settings: { order: "title" } })];
    renderApp("/");
    await screen.findByRole("link", { name: "Supply chain" });
    expect(links(await block("Favorites")).slice(0, 2)).toEqual(["Daily business", "Supply chain"]);
  });

  it("has the latest favorite first however many there are", async () => {
    const { areas } = signedIn();
    for (let i = 0; i < 205; i++) {
      const id = `many${i}`;
      addDashboard(areas.dashboards, id, emptyModel(`Plant ${String(i).padStart(3, "0")}`));
      // The last by title is the one marked last.
      areas.shell.stars.push({ dashboardId: id, at: i + 1 });
    }
    renderApp("/");
    await screen.findByRole("link", { name: "Plant 204" });
    const names = links(await block("Favorites"));
    expect(names[0]).toBe("Plant 204");
    expect(names.filter((name) => name?.startsWith("Plant"))).toHaveLength(205);
  });

  it("keeps the rows with their time when the connection is lost", async () => {
    const { areas } = signedIn();
    areas.shell.stars.push({ dashboardId: "d1", at: 1 });
    const { app } = renderApp("/");
    await screen.findByRole("link", { name: "Daily business" });
    const answer = globalThis.fetch;
    vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) =>
      String(input instanceof Request ? input.url : input).includes("/stars")
        ? Promise.reject(new TypeError("Failed to fetch"))
        : answer(input, init),
    );
    await act(() => app.queryClient.invalidateQueries({ queryKey: ["home"] }));
    const favorites = await block("Favorites");
    expect(await within(favorites).findByText(/no connection to the server/)).toBeTruthy();
    expect(within(favorites).getByRole("link", { name: "Daily business" })).toBeTruthy();
    expect(within(await block("Recently used")).queryByText(/no connection/)).toBeNull();
  });

  it("asks for the lists beside the view, not after it", async () => {
    const server = signedIn();
    const { user } = renderApp("/dashboards");
    await screen.findByRole("heading", { level: 1, name: "Dashboards" });
    const answer = server.holdNext("/api/orgs/o1/start");
    const before = server.calls.length;
    const asked = () => server.calls.slice(before).map((call) => call.path);
    await user.click(screen.getByRole("link", { name: "Home" }));
    await waitFor(() => expect(asked()).toContain("/api/orgs/o1/recents?limit=10"));
    expect(asked()).toContain("/api/orgs/o1/stars?limit=200");
    answer();
    expect(await block("Favorites")).toBeTruthy();
  });

  it("lists what was opened last with how long ago", async () => {
    const { areas } = signedIn();
    areas.shell.views.push({ dashboardId: "d1", at: Date.now() - 12 * 60_000 });
    renderApp("/");
    const recents = await block("Recently used");
    expect(await within(recents).findByRole("link", { name: "Daily business" })).toBeTruthy();
    expect(within(recents).getByText(/12 min/)).toBeTruthy();
  });

  it("keeps a failure in its block and asks again", async () => {
    const server = signedIn();
    server.failNext("/api/orgs/o1/stars?limit=200", 500, "internal");
    const { user } = renderApp("/");
    const favorites = await block("Favorites");
    await user.click(await within(favorites).findByRole("button", { name: "Try again" }));
    expect(await within(favorites).findByText(/No favorites yet/)).toBeTruthy();
    expect(within(await block("Recently used")).queryByRole("button")).toBeNull();
  });

  it("has a button for each quick action the person may take, in the view's order", async () => {
    const { areas } = signedIn();
    areas.start.own = [
      startBlock("quickActions", [0, 0, 8, 4], {
        settings: { actions: ["explore", "datasource", "dashboard"] },
      }),
    ];
    const { user, location } = renderApp("/");
    const actions = await block("Quick actions");
    // An editor makes no data sources.
    expect(
      within(actions)
        .getAllByRole("link")
        .map((link) => link.getAttribute("aria-label")),
    ).toEqual(["Open Explore", "New dashboard"]);
    await user.click(within(actions).getByRole("link", { name: "New dashboard" }));
    await screen.findByRole("heading", { level: 1, name: "Dashboards" });
    expect(location().pathname).toBe("/dashboards");
  });

  it("leaves out what it cannot draw yet, without a gap", async () => {
    const { areas } = signedIn();
    areas.start.own = [
      startBlock("activity", [0, 0, 24, 5]),
      startBlock("favorites", [0, 5, 8, 7]),
      startBlock("recents", [8, 5, 8, 7], { settings: { kinds: ["queries"] } }),
    ];
    renderApp("/");
    const favorites = await block("Favorites");
    expect(favorites.parentElement?.style.getPropertyValue("--row")).toBe("1");
    expect(blockNames()).toEqual(["Favorites"]);
  });

  it("says that a block is gone without naming what it showed", async () => {
    const { areas } = signedIn();
    areas.start.own = [startBlock("favorites", [0, 0, 8, 7], { available: false })];
    renderApp("/");
    expect(
      await within(await block("Favorites")).findByText(
        "This block is no longer available to you.",
      ),
    ).toBeTruthy();
  });

  it("has the view's own order on a phone", async () => {
    stubPhone();
    const { areas } = signedIn();
    areas.start.own = [startBlock("favorites", [0, 0, 8, 7]), startBlock("recents", [8, 0, 8, 7])];
    areas.start.narrowOrder = ["recents", "favorites"];
    renderApp("/");
    await block("Favorites");
    expect(blockNames()).toEqual(["Recently used", "Favorites"]);
  });

  it("tells a person without rights who can help", async () => {
    signedIn("guest", { guest: [] });
    renderApp("/");
    expect(
      await screen.findByRole("heading", { name: "Nothing is shared with you yet" }),
    ).toBeTruthy();
    expect(screen.getByText(/administrators of Shop/)).toBeTruthy();
    expect(
      screen.getByRole("heading", { level: 1, name: "Welcome to Kalzit, Ada Lovelace" }),
    ).toBeTruthy();
  });

  it("has the lists for a person who may read a dashboard only through a grant", async () => {
    const { areas } = signedIn("guest", { guest: [] });
    areas.start.somewhere = ["dashboards:read"];
    renderApp("/");
    expect(await block("Favorites")).toBeTruthy();
    expect(blockNames()).toEqual(["Favorites", "Recently used"]);
    expect(screen.queryByText("Nothing is shared with you yet")).toBeNull();
  });

  it("does not call a view empty whose blocks it cannot draw yet", async () => {
    const { areas } = signedIn();
    areas.start.own = [startBlock("activity", [0, 0, 24, 5])];
    renderApp("/");
    expect(
      await screen.findByRole("heading", { name: "These blocks cannot be shown yet" }),
    ).toBeTruthy();
    expect(screen.queryByText("This view is empty")).toBeNull();
  });

  it("says so when a view is empty or from a newer version", async () => {
    const { areas } = signedIn();
    areas.start.own = [];
    const { view } = renderApp("/");
    expect(await screen.findByRole("heading", { name: "This view is empty" })).toBeTruthy();
    view.unmount();
    areas.start.readable = false;
    renderApp("/");
    expect(await screen.findByRole("heading", { name: "This view cannot be shown" })).toBeTruthy();
  });

  it("asks again when the page itself could not be loaded", async () => {
    const server = signedIn();
    server.failNext("/api/orgs/o1/start", 500, "internal");
    const { user } = renderApp("/");
    expect(await screen.findByText("Home could not be loaded.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await block("Favorites")).toBeTruthy();
  });
});
