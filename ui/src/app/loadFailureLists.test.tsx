import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { FAKE_STATUS_ON } from "../features/alerting/test/fakeAlerting";
import { emptyModel, type PanelModel } from "../features/dashboards/model";
import { addDashboard } from "../features/dashboards/test/fakeDashboards";
import { PG_ID } from "../features/datasources/test/fakeDatasources";
import { writePreference } from "../lib/storage";
import { SIDEBAR_STORAGE_KEY } from "../shell/sidebarState";
import { failWhile } from "../test/failWhile";
import { type FakeServer, installFakeServer, TEST_USER } from "../test/fakeServer";
import { renderApp } from "../test/renderApp";

/*
 * Lists, pickers and pages that decide by permissions (the pages of loadFailures.test.tsx aside):
 * a load that failed is not an empty list and not a missing right.
 */

const PANEL: PanelModel = {
  id: "p1",
  type: "stat",
  title: "Orders",
  grid: { x: 0, y: 0, w: 12, h: 8 },
  targets: [{ refId: "A", datasourceId: PG_ID, query: { sql: "SELECT 1 AS v" } }],
  transformations: [],
  options: {},
  fieldConfig: {},
};

function setup(role = "admin"): FakeServer {
  const server = installFakeServer({
    signedIn: true,
    user: { ...TEST_USER, isServerAdmin: false, orgs: [{ id: "o1", name: "Org", role }] },
  });
  addDashboard(server.areas.dashboards, "d-main", { ...emptyModel("Main"), panels: [PANEL] });
  addDashboard(server.areas.dashboards, "d-stock", emptyModel("Stock"));
  return server;
}

type User = ReturnType<typeof renderApp>["user"];

const retry = (scope: HTMLElement) => within(scope).findByRole("button", { name: "Try again" });

describe("pages that decide by permissions, while the organization does not answer", () => {
  it.each([
    { path: "/explore/saved", wrong: "No saved analyses for this account" },
    { path: "/explore/saved/trash", wrong: "No saved analyses for this account" },
    { path: "/dashboards/trash", wrong: "No access" },
    { path: "/data-sources/new", wrong: "No access" },
    { path: "/explore", wrong: "Explore is not available to your role" },
  ])("$path says so, and opens on another try", async ({ path, wrong }) => {
    setup();
    const outage = failWhile(/\/orgs\/o1$/);
    const { user } = renderApp(path);
    const name = "The organization is not answering right now";
    expect(await screen.findByRole("heading", { name })).toBeTruthy();
    expect(screen.queryByText(wrong)).toBeNull();
    outage.mend();
    await user.click(await retry(document.body));
    await waitFor(() => expect(screen.queryByRole("heading", { name })).toBeNull());
    expect(screen.queryByText(wrong)).toBeNull();
  });
});

it("Explore does not say “no access” while the sources did not answer", async () => {
  setup("viewer");
  const outage = failWhile(/\/datasources$/);
  const { user } = renderApp("/explore");
  const failed = "The data sources could not be loaded";
  expect(await screen.findByRole("heading", { name: failed })).toBeTruthy();
  outage.mend();
  await user.click(await retry(document.body));
  // The answer: no source is open to this viewer.
  expect(
    await screen.findByRole("heading", { name: "Explore is not available to your role" }),
  ).toBeTruthy();
});

describe("lists and pickers whose load failed", () => {
  it.each([
    {
      path: "/dashboards/library",
      address: /\/library-panels(\?|$)/,
      failed: "The library panels could not be loaded.",
      empty: "No library panels",
    },
    {
      path: "/dashboards/playlists",
      address: /\/playlists\?/,
      failed: "The playlists could not be loaded.",
      empty: "No playlists yet",
    },
    {
      path: "/alerting/rules/new",
      address: /\/contact-points$/,
      failed: "The contact points could not be loaded.",
      empty: "No contact points yet. An admin of the organization adds them.",
    },
  ])("$path", async ({ path, address, failed, empty }) => {
    const server = setup();
    server.areas.alerting.status = { ...FAKE_STATUS_ON };
    const outage = failWhile(address);
    const { user } = renderApp(path);
    expect(await screen.findByText(failed)).toBeTruthy();
    expect(screen.queryByText(empty)).toBeNull();
    outage.mend();
    await user.click(await retry(document.body));
    expect(await screen.findByText(empty)).toBeTruthy();
    expect(screen.queryByText(failed)).toBeNull();
  });

  async function edit(user: User) {
    await user.click((await screen.findAllByRole("button", { name: "Edit" }))[0] as HTMLElement);
  }

  it.each([
    {
      name: "the dashboards to copy a panel to",
      address: /\/dashboards(\?|$)/,
      open: async (user: User) => {
        const panel = await screen.findByRole("article", { name: "Orders" });
        await user.click(within(panel).getByRole("button", { name: "Panel menu of “Orders”" }));
        await user.click(
          await screen.findByRole("menuitem", { name: "Copy to another dashboard: “Orders”" }),
        );
        return screen.getByRole("dialog", { name: "Copy panel to another dashboard" });
      },
      failed: "The dashboards could not be loaded.",
      loaded: (scope: HTMLElement) => within(scope).findByRole("radio", { name: "Stock" }),
    },
    {
      name: "the library panels to add",
      address: /\/library-panels(\?|$)/,
      open: async (user: User) => {
        await user.click(screen.getByRole("button", { name: "Add" }));
        await user.click(screen.getByRole("button", { name: /^Library panel/ }));
        return screen.getByRole("dialog", { name: "Add library panel" });
      },
      failed: "The library panels could not be loaded.",
      loaded: (scope: HTMLElement) => within(scope).findByText("No library panels"),
    },
    {
      name: "the analyses for a panel",
      address: /\/analyses\?/,
      open: async (user: User) => {
        await user.click(screen.getByRole("button", { name: "Add" }));
        await user.click(screen.getByRole("button", { name: "All" }));
        const editor = await screen.findByRole("region", { name: "New panel" });
        await user.click(within(editor).getByRole("radio", { name: /From saved analysis/ }));
        return within(editor).findByRole("region", { name: "Choose a saved analysis" });
      },
      failed: "The saved analyses could not be loaded.",
      loaded: (scope: HTMLElement) => within(scope).findByText("No matching analyses."),
    },
  ])("$name", async ({ address, open, failed, loaded }) => {
    setup();
    const { user } = renderApp("/dashboards/d-main");
    await edit(user);
    const outage = failWhile(address);
    const scope = await open(user);
    expect(await within(scope).findByText(failed)).toBeTruthy();
    // Neither an empty list nor a count of nothing.
    expect(within(scope).queryByText(/^No |^0 /)).toBeNull();
    outage.mend();
    await user.click(await retry(scope));
    expect(await loaded(scope)).toBeTruthy();
    expect(within(scope).queryByText(failed)).toBeNull();
  });

  it("the dashboards for a playlist, with the titles of its entries", async () => {
    const server = setup();
    server.areas.dashboardFeatures.playlists.push({
      id: "pl1",
      name: "Wall",
      intervalSeconds: 60,
      items: [{ type: "dashboard", dashboardId: "d-stock" }],
      version: 1,
    });
    const outage = failWhile(/\/dashboards(\?|$)/);
    const { user } = renderApp("/dashboards/playlists");
    await user.click(await screen.findByRole("button", { name: "Actions for Wall" }));
    await user.click(screen.getByRole("menuitem", { name: "Change" }));
    const dialog = screen.getByRole("dialog", { name: "Change playlist" });
    const failed = "The dashboards could not be loaded.";
    expect(await within(dialog).findByText(failed)).toBeTruthy();
    expect(await within(dialog).findByText("Entry 1: title not loaded")).toBeTruthy();
    expect(within(dialog).queryByText("d-stock")).toBeNull();
    outage.mend();
    await user.click(await retry(dialog));
    expect(await within(dialog).findByRole("button", { name: "Add “Main”" })).toBeTruthy();
    expect(await within(dialog).findByRole("button", { name: "Remove “Stock”" })).toBeTruthy();
    expect(within(dialog).queryByText(failed)).toBeNull();
  });

  it("the dashboards that show a library panel", async () => {
    const server = setup();
    server.areas.dashboardFeatures.libraryPanels.push({
      id: "lib-1",
      folderId: null,
      name: "Revenue",
      model: { ...PANEL },
      version: 1,
    });
    addDashboard(server.areas.dashboards, "d-lib", {
      ...emptyModel("With library"),
      panels: [{ ...PANEL, targets: [], libraryPanelId: "lib-1" }],
    });
    const outage = failWhile(/\/library-panels\/lib-1\/uses/);
    const { user } = renderApp("/dashboards/library");
    await user.click(await screen.findByText("Dashboards showing it"));
    expect(await screen.findByText("The dashboards could not be loaded.")).toBeTruthy();
    outage.mend();
    await user.click(await retry(document.body));
    expect(await screen.findByRole("link", { name: "With library" })).toBeTruthy();
  });

  it("the dashboards to pin", async () => {
    setup();
    const outage = failWhile(/\/search\?/);
    const { user } = renderApp("/dashboards");
    const pins = await screen.findByRole("region", { name: "Pinned" });
    await user.click(await within(pins).findByRole("button", { name: "Pin dashboard" }));
    const dialog = await screen.findByRole("dialog", { name: "Pin a dashboard" });
    expect(await within(dialog).findByText("The dashboards could not be loaded.")).toBeTruthy();
    outage.mend();
    await user.click(await retry(dialog));
    expect(await within(dialog).findByRole("button", { name: "Stock" })).toBeTruthy();
  });

  it("the pins on the collapsed sidebar", async () => {
    writePreference(SIDEBAR_STORAGE_KEY, "true");
    const server = setup();
    server.areas.shell.pins.push({ dashboardId: "d-stock", at: 1 });
    const outage = failWhile(/\/pins$/);
    const { user } = renderApp("/dashboards");
    const again = await screen.findByRole("button", {
      name: "The pins could not be loaded. Try again",
    });
    outage.mend();
    await user.click(again);
    const pins = await screen.findByRole("list", { name: "Pinned" });
    expect(within(pins).getByRole("link", { name: "Stock" })).toBeTruthy();
  });
});
