import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { FAKE_STATUS_ROUTING, fakePolicy, fakeRoot } from "../features/alerting/test/fakeAlerting";
import { addAnalysis } from "../features/analyses/test/fakeAnalyses";
import { emptyModel, type PanelModel } from "../features/dashboards/model";
import { addDashboard } from "../features/dashboards/test/fakeDashboards";
import { PG_ID } from "../features/datasources/test/fakeDatasources";
import { FAKE_REPORTS_ON, fakeReport } from "../features/reports/test/fakeReports";
import { SAMPLE_APP } from "../features/settings/test/fake075";
import { SIDEBAR_STORAGE_KEY } from "../shell/sidebarState";
import { failWhile } from "../test/failWhile";
import { type FakeServer, installFakeServer, TEST_USER } from "../test/fakeServer";
import { renderApp } from "../test/renderApp";
import { pickOption } from "../test/select";

/*
 * A load that failed never reads as "nothing there" or "not for you": each place says that it
 * could not load, and "Try again" brings what is there. Missing rights keep their own message.
 */

const ORG_UNAVAILABLE = "The organization is not answering right now";

const PANEL: PanelModel = {
  id: "p1",
  type: "stat",
  title: "Revenue today",
  grid: { x: 0, y: 0, w: 12, h: 8 },
  targets: [{ refId: "A", datasourceId: PG_ID, query: { sql: "SELECT 1 AS v" } }],
  transformations: [],
  options: {},
  fieldConfig: {},
};

function setup(role = "admin", orgs = [{ id: "o1", name: "Org", role }]): FakeServer {
  const server = installFakeServer({
    signedIn: true,
    user: { ...TEST_USER, isServerAdmin: false, orgs },
  });
  const { areas } = server;
  addDashboard(areas.dashboards, "d-stock", {
    ...emptyModel("Stock"),
    tags: ["ops"],
    panels: [PANEL],
  });
  areas.alerting.status = { ...FAKE_STATUS_ROUTING };
  areas.alerting.contactPoints = [
    { id: "mailbox", name: "Mailbox", kind: "mail", language: "en", details: false },
  ];
  areas.alerting.policies = [
    fakeRoot({ contactPointIds: ["mailbox"] }),
    fakePolicy("p-lager", "org-root", 0, { name: "Lager" }),
  ];
  areas.reports.status = { ...FAKE_REPORTS_ON };
  areas.reports.reports = [fakeReport("r1")];
  areas.server075.apps.list.push(SAMPLE_APP);
  return server;
}

const retry = (scope: HTMLElement = document.body) =>
  within(scope).findByRole("button", { name: "Try again" });

describe("pages whose load failed", () => {
  it.each([
    {
      name: "an app",
      path: "/apps/dev.nordlicht.capacity/overview",
      address: /\/apps$/,
      failed: "The app could not be loaded",
      wrong: "App not available",
      loaded: () => screen.findByText("App by Nordlicht Data"),
    },
    {
      name: "the alerting history",
      path: "/alerting/history",
      address: /\/alerting\/history\?/,
      failed: "The history could not be loaded",
      wrong: "Nothing happened in this range.",
      loaded: () => screen.findByText("Nothing happened in this range."),
    },
    {
      name: "a report",
      path: "/reports/r1",
      address: /\/reports\/r1$/,
      failed: "The report could not be loaded",
      wrong: "This report does not exist, or you cannot see it.",
      loaded: () => screen.findByLabelText("Name"),
    },
    {
      name: "the report a new one copies",
      path: "/reports/new?copy=r1",
      address: /\/reports\/r1$/,
      failed: "The report to copy could not be loaded",
      wrong: "New report",
      loaded: () => screen.findByDisplayValue(/Wochenbericht Vertrieb/),
    },
    {
      name: "a policy without the organization",
      path: "/alerting/policies/p-lager",
      address: /\/orgs\/o1$/,
      failed: ORG_UNAVAILABLE,
      wrong: "No access to alerting",
      loaded: () => screen.findByRole("heading", { level: 1, name: "Lager" }),
    },
    {
      name: "a contact point without the organization",
      path: "/alerting/contact-points/mailbox",
      address: /\/orgs\/o1$/,
      failed: ORG_UNAVAILABLE,
      wrong: "No access to alerting",
      loaded: () => screen.findByRole("heading", { level: 1, name: "Mailbox" }),
    },
    {
      name: "the reports without the organization",
      path: "/reports/r1",
      address: /\/orgs\/o1$/,
      failed: ORG_UNAVAILABLE,
      wrong: "Reports are not open to you",
      loaded: () => screen.findByLabelText("Name"),
    },
  ])("say so and load on another try: $name", async ({ path, address, failed, wrong, loaded }) => {
    setup();
    const outage = failWhile(address);
    const { user } = renderApp(path);
    expect(await screen.findByRole("heading", { name: failed })).toBeTruthy();
    expect(screen.queryByText(wrong)).toBeNull();
    outage.mend();
    await user.click(await retry());
    expect(await loaded()).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole("heading", { name: failed })).toBeNull());
  });

  it("keep the message for an app that is not there for the person", async () => {
    setup();
    renderApp("/apps/dev.nordlicht.other/overview");
    expect(await screen.findByRole("heading", { name: "App not available" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });

  it("keep the message for alerting that is closed to the person", async () => {
    installFakeServer({
      signedIn: true,
      user: {
        ...TEST_USER,
        isServerAdmin: false,
        orgs: [{ id: "o1", name: "Org", role: "tester" }],
      },
      rolePermissions: { tester: ["dashboards:read"] },
    });
    renderApp("/alerting/contact-points/new");
    expect(await screen.findByRole("heading", { name: "No access to alerting" })).toBeTruthy();
    expect(screen.queryByText(ORG_UNAVAILABLE)).toBeNull();
  });
});

describe("a saved analysis", () => {
  function withAnalysis() {
    const server = setup();
    return addAnalysis(server.areas.analyses, {
      title: "Customers",
      datasourceId: PG_ID,
      query: { sql: "SELECT 1" },
    });
  }

  it.each([
    { address: /\/analyses\/[^/?]+$/, failed: "The analysis could not be loaded" },
    { address: /\/orgs\/o1$/, failed: ORG_UNAVAILABLE },
  ])("says “$failed” and loads on another try", async ({ address, failed }) => {
    const stored = withAnalysis();
    const outage = failWhile(address);
    const { user } = renderApp(`/explore/saved/${stored.id}`);
    expect(await screen.findByRole("heading", { name: failed })).toBeTruthy();
    outage.mend();
    await user.click(await retry());
    expect(await screen.findByRole("heading", { level: 1, name: "Customers" })).toBeTruthy();
  });

  it("says that there is no organization instead of loading forever", async () => {
    setup("admin", []);
    renderApp("/explore/saved/a1");
    expect(await screen.findByRole("heading", { name: "No organization yet" })).toBeTruthy();
  });
});

it.each([
  { path: "/alerting/rules/new?from=r1", address: /\/alerting\/rules\/r1$/, back: "/alerting" },
  { path: "/alerting/policies/new", address: /\/orgs\/o1$/, back: "/alerting" },
  { path: "/explore/saved/a1", address: /\/orgs\/o1$/, back: "/explore/saved" },
  { path: "/reports/r1", address: /\/reports\/r1$/, back: "/reports" },
  { path: "/reports/r1/runs", address: /\/reports\/r1$/, back: "/reports" },
  { path: "/reports/r1/preview", address: /\/reports\/r1$/, back: "/reports" },
  { path: "/reports/new?copy=r1", address: /\/reports\/r1$/, back: "/reports" },
])("the way back stays in the top bar of $path", async ({ path, address, back }) => {
  setup();
  failWhile(address);
  renderApp(path);
  await retry();
  const trail = screen.getByRole("navigation", { name: "Breadcrumbs" });
  expect(within(trail).getAllByRole("link")[0]?.getAttribute("href")).toBe(back);
});

describe("parts of a page whose load failed", () => {
  it("the pins say so in the sidebar and come back on another try", async () => {
    const server = setup();
    server.areas.shell.pins.push({ dashboardId: "d-stock", at: 1 });
    const outage = failWhile(/\/pins$/);
    const { user } = renderApp("/dashboards");
    const region = await screen.findByRole("region", { name: "Pinned" });
    expect(await within(region).findByText(/The pins could not be loaded\./)).toBeTruthy();
    outage.mend();
    await user.click(await retry(region));
    await waitFor(() => {
      const pins = screen.getByRole("region", { name: "Pinned" });
      expect(within(pins).getByRole("link", { name: "Stock" })).toBeTruthy();
    });
    // The button is gone: the keyboard goes on at the pins, not at the top of the page.
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Pinned" })),
    );
  });

  it("the pins of the collapsed sidebar take the keyboard once another try brings them", async () => {
    const server = setup();
    server.areas.shell.pins.push({ dashboardId: "d-stock", at: 1 });
    window.localStorage.setItem(SIDEBAR_STORAGE_KEY, "true");
    const outage = failWhile(/\/pins$/);
    const { user } = renderApp("/dashboards");
    const nav = await screen.findByRole("navigation", { name: "Main navigation" });
    const again = await within(nav).findByRole("button", {
      name: /The pins could not be loaded\./,
    });
    outage.mend();
    await user.click(again);
    const pin = await within(nav).findByRole("link", { name: "Stock" });
    await waitFor(() => expect(document.activeElement).toBe(pin));
  });

  it("the hints on Start do not say that nothing needs a look", async () => {
    setup();
    const outage = failWhile(/\/datasources\/status$/);
    const { user } = renderApp("/");
    const hints = await screen.findByRole("region", { name: "Hints" });
    expect(await within(hints).findByText("Some hints could not be loaded.")).toBeTruthy();
    expect(within(hints).queryByText("Nothing needs a look right now.")).toBeNull();
    outage.mend();
    await user.click(await retry(hints));
    await waitFor(() =>
      expect(within(hints).queryByText("Some hints could not be loaded.")).toBeNull(),
    );
    expect(await within(hints).findByText("Nothing needs a look right now.")).toBeTruthy();
  });

  it.each([
    { shape: "a button", links: 1 },
    { shape: "the menu of many links", links: 3 },
  ])("the dashboards of a tag, in $shape", async ({ links }) => {
    const server = setup();
    addDashboard(server.areas.dashboards, "d-main", {
      ...emptyModel("Main"),
      links: Array.from({ length: links }, (_, index) =>
        index === 0
          ? { type: "dashboards" as const, title: "Operations", tag: "ops" }
          : { type: "url" as const, title: `Doc ${index}`, url: `https://docs.example/${index}` },
      ),
    });
    const outage = failWhile(/\/dashboards\?(?:.*&)?tag=ops/);
    const { user } = renderApp("/dashboards/d-main");
    const opener = await screen.findByText(links === 1 ? "Operations" : "Links");
    await user.click(opener);
    expect(await screen.findByText("The dashboards could not be loaded.")).toBeTruthy();
    expect(screen.queryByText("No other dashboard has this tag.")).toBeNull();
    outage.mend();
    await user.click(
      await screen.findByRole(links === 1 ? "button" : "menuitem", { name: "Try again" }),
    );
    const stock = await screen.findByRole(links === 1 ? "link" : "menuitem", { name: "Stock" });
    // In a menu the entry pressed is gone: focus stays in the menu.
    if (links > 1) {
      await waitFor(() =>
        expect(document.activeElement?.closest('[role="menu"]')).toBe(
          stock.closest('[role="menu"]'),
        ),
      );
    }
  });

  it("the status of the sources on Start", async () => {
    setup();
    const outage = failWhile(/\/datasources\/status$/);
    const { user } = renderApp("/");
    const card = await screen.findByRole("region", { name: "Source status" });
    const again = await retry(card);
    expect(within(card).queryByText("No data sources yet.")).toBeNull();
    outage.mend();
    await user.click(again);
    expect((await within(card).findAllByRole("listitem")).length).toBeGreaterThan(0);
    expect(within(card).queryByRole("button", { name: "Try again" })).toBeNull();
  });

  it("the next entries of the alerting history, said where they were asked for", async () => {
    const server = setup();
    const change = (id: string, ruleName: string) => ({
      id,
      ruleId: id,
      ruleName,
      fingerprint: "f",
      labels: {},
      kind: "transition",
      fromState: "ok",
      toState: "firing",
      value: 1,
      error: null,
      silenceId: null,
      contactPointId: null,
      event: null,
      attempt: null,
      result: null,
      at: Date.now() - 60_000,
    });
    server.areas.alerting.history = [change("h1", "Stock low"), change("h2", "Orders late")];
    server.areas.alerting.historyPageSize = 1;
    const outage = failWhile(/\/alerting\/history\?(?:.*&)?cursor=/);
    const { user } = renderApp("/alerting/history");
    const more = await screen.findByRole("button", { name: "Load more" });
    // The region is there before its text, or a screen reader does not announce it.
    const region = more.previousElementSibling;
    expect(region?.getAttribute("role")).toBe("alert");
    expect(region?.textContent).toBe("");
    await user.click(more);
    await waitFor(() => expect(region?.textContent).not.toBe(""));
    expect(screen.getAllByText("Stock low").length).toBeGreaterThan(0);
    outage.mend();
    await user.click(screen.getByRole("button", { name: "Load more" }));
    expect((await screen.findAllByText("Orders late")).length).toBeGreaterThan(0);
    await waitFor(() => expect(region?.textContent).toBe(""));
  });

  it("the dashboards a report picks from", async () => {
    setup();
    const outage = failWhile(/\/dashboards(\?|$)/);
    const { user } = renderApp("/reports/new");
    const failed = "The dashboards could not be loaded.";
    expect(await screen.findByText(failed)).toBeTruthy();
    outage.mend();
    await user.click(await retry());
    await waitFor(() => expect(screen.queryByText(failed)).toBeNull());
    await pickOption(user, screen.getByLabelText("Dashboard"), "Stock");
    expect(screen.getByLabelText("Dashboard").textContent).toContain("Stock");
  });

  it("the panels a report picks from", async () => {
    const server = setup();
    const stored = fakeReport("r1", { dashboardId: "d-stock", panelIds: ["p1"] });
    server.areas.reports.reports = [stored];
    const outage = failWhile(/\/dashboards\/d-stock$/);
    const { user } = renderApp("/reports/r1");
    expect(
      await screen.findByText("The panels of this dashboard could not be loaded."),
    ).toBeTruthy();
    expect(screen.queryByText("This dashboard does not exist, or you cannot read it.")).toBeNull();
    outage.mend();
    await user.click(await retry());
    expect(await screen.findByRole("checkbox", { name: "Revenue today" })).toBeTruthy();
  });
});
