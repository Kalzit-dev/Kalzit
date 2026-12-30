import { screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installFakeServer, TEST_USER } from "../../test/fakeServer";
import { stubPhone } from "../../test/matchMedia";
import { renderApp } from "../../test/renderApp";
import { pickOption } from "../../test/select";
import { PG_ID } from "../datasources/test/fakeDatasources";
import { type DashboardModel, emptyModel, type PanelModel, type VariableModel } from "./model";
import { addDashboard } from "./test/fakeDashboards";
import { filterCount } from "./Variables";

/**
 * A dashboard's toolbar on a phone (phone audit M-12, D7; board MobileNav, frame 4): the time
 * range, "Filter" with the count of the variables, refresh and "…" with everything else.
 */

beforeEach(stubPhone);
afterEach(() => {
  vi.unstubAllGlobals();
});

const orders: PanelModel = {
  id: "p1",
  type: "table",
  title: "Orders",
  grid: { x: 0, y: 0, w: 12, h: 8 },
  targets: [
    {
      refId: "A",
      datasourceId: PG_ID,
      query: { sql: "SELECT * FROM orders WHERE env = $env AND note = $text" },
    },
  ],
  transformations: [],
  options: {},
  fieldConfig: {},
};

const variables: VariableModel[] = [
  { name: "env", label: "Environment", type: "custom", options: ["prod", "test"] },
  { name: "text", label: "Search text", type: "textbox" },
  { name: "secret", type: "custom", options: ["x"], hide: "variable" },
  { name: "fixed", type: "constant", current: "1" },
];

function setup(role: string, extra: Partial<DashboardModel> = {}) {
  const server = installFakeServer({
    signedIn: true,
    user: { ...TEST_USER, isServerAdmin: false, orgs: [{ id: "o1", name: "Org", role }] },
  });
  addDashboard(server.areas.dashboards, "d-main", {
    ...emptyModel("Main"),
    panels: [orders],
    ...extra,
  });
  return server;
}

async function open() {
  const app = renderApp("/dashboards/d-main");
  await screen.findByRole("heading", { level: 1, name: "Main" });
  return app;
}

/** The names of the entries of "…". */
async function openMore(user: Awaited<ReturnType<typeof open>>["user"]) {
  await user.click(screen.getByRole("button", { name: "More" }));
  return screen.getByRole("menu", { name: "More" });
}

describe("the dashboard toolbar on a phone", () => {
  it("counts the variables offered, and for an ad hoc variable its filters", () => {
    expect(filterCount(variables, {})).toBe(2);
    const adhoc: VariableModel = { name: "f", type: "adhoc" };
    expect(filterCount([adhoc], { f: [] })).toBe(0);
    expect(filterCount([...variables, adhoc], { f: ["a", "b", "c"] })).toBe(5);
  });

  it("opens the variables as a sheet and applies a choice at once", async () => {
    const server = setup("viewer", { variables });
    const { user } = await open();
    expect(screen.queryByRole("region", { name: "Variables" })).toBeNull();
    const button = screen.getByRole("button", { name: "Filter (2)" });
    await user.click(button);
    const sheet = screen.getByRole("dialog", { name: "Filter" });
    expect(within(sheet).getByRole("textbox", { name: "Search text" })).toBeTruthy();
    await pickOption(user, within(sheet).getByRole("combobox", { name: "Environment" }), "test");
    await waitFor(() => {
      const call = server.calls.filter((c) => c.path.includes("/panels/")).at(-1);
      expect(call?.body).toMatchObject({ variables: { env: "test" } });
    });
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog", { name: "Filter" })).toBeNull();
    expect(document.activeElement).toBe(button);
  });

  it("gives a variable of several values the frame of a field in the sheet", async () => {
    const region: VariableModel = {
      name: "region",
      label: "Region",
      type: "custom",
      options: ["Nord", "Ost"],
      current: ["Nord"],
      multi: true,
    };
    setup("viewer", { variables: [region] });
    const { user } = await open();
    await user.click(screen.getByRole("button", { name: /^Filter/ }));
    const sheet = screen.getByRole("dialog", { name: "Filter" });
    const picker = within(sheet).getByRole("button", { name: "Region: Nord" });
    expect(picker.classList.contains("select")).toBe(true);
    await user.click(picker);
    await user.click(screen.getByRole("menuitemcheckbox", { name: "Ost" }));
    expect(within(sheet).getByRole("button", { name: "Region: All" })).toBeTruthy();
  });

  it("shows in the sheet the whole reason why a variable has no values", async () => {
    const city: VariableModel = {
      name: "city",
      type: "query",
      datasourceId: PG_ID,
      query: { sql: "SELECT city FROM a" },
    };
    const server = setup("viewer", { variables: [city] });
    const path = "/api/orgs/o1/dashboards/d-main/variables/city/options";
    server.failNext(path, 404, "not_found");
    const { user } = await open();
    // The page reads the options before the sheet is open; opening it reads them again.
    await screen.findByText(/not part of the saved dashboard/);
    server.failNext(path, 404, "not_found");
    await user.click(screen.getByRole("button", { name: "Filter (1)" }));
    const sheet = screen.getByRole("dialog", { name: "Filter" });
    const words = await within(sheet).findByText(/not part of the saved dashboard/);
    // A phone has no tooltip: the text wraps instead of being cut.
    expect(words.className).toBe("");
    expect(words.closest(".field__error")?.hasAttribute("title")).toBe(false);
  });

  it("shows no Filter button without a variable to choose", async () => {
    setup("viewer", { variables: [{ name: "fixed", type: "constant", current: "1" }] });
    await open();
    expect(screen.queryByRole("button", { name: /^Filter/ })).toBeNull();
  });

  it("keeps the range's steps, sharing, the star and the view for a viewer in the menu", async () => {
    setup("viewer", {
      links: [{ type: "url", title: "Runbook", url: "https://example.com/run" }],
    });
    const { user, location } = await open();
    const menu = await openMore(user);
    for (const name of [
      "Share",
      "Copy link with time range",
      "Export as JSON",
      "Move the time range forward",
      "Zoom out: twice the time range",
      "Runbook",
      "Dashboard info",
    ]) {
      expect(within(menu).getByRole("menuitem", { name }), name).toBeTruthy();
    }
    expect(within(menu).getByRole("menuitemcheckbox", { name: "Favorite" })).toBeTruthy();
    expect(within(menu).getByRole("menuitemcheckbox", { name: "Annotations" })).toBeTruthy();
    expect(within(menu).queryByRole("menuitem", { name: "Edit" })).toBeNull();
    await user.click(within(menu).getByRole("menuitem", { name: "Move the time range back" }));
    expect(location().search).toMatchObject({ from: "now-12h", to: "now-6h" });
    // The sheet stays for the next step, and its heading names the range.
    await user.click(within(menu).getByRole("menuitem", { name: "Move the time range back" }));
    expect(location().search).toMatchObject({ from: "now-18h", to: "now-12h" });
    expect(within(menu).getByRole("group", { name: "Time range: now-18h – now-12h" })).toBeTruthy();
  });

  it("lists a tag's dashboards in the menu, and says when they could not be loaded", async () => {
    const server = setup("viewer", {
      variables,
      links: [{ type: "dashboards", title: "Same team", tag: "team" }],
    });
    addDashboard(server.areas.dashboards, "d-other", { ...emptyModel("Other"), tags: ["team"] });
    let down = true;
    const answered = globalThis.fetch;
    vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) =>
      down && String(input).includes("tag=team")
        ? Promise.resolve(Response.json({ error: { code: "internal" } }, { status: 500 }))
        : answered(input, init),
    );
    const { user } = await open();
    const failed = within(await openMore(user)).getByRole("group", { name: "Same team" });
    expect(await within(failed).findByText("The dashboards could not be loaded.")).toBeTruthy();
    expect(within(failed).queryByText("No other dashboard has this tag.")).toBeNull();
    down = false;
    await user.click(within(failed).getByRole("menuitem", { name: "Try again" }));
    const menu = await openMore(user);
    expect(await within(menu).findByRole("menuitem", { name: "Other" })).toBeTruthy();
  });

  it("keeps the links in TV mode and for a panel shown alone", async () => {
    setup("viewer", {
      variables,
      links: [{ type: "url", title: "Runbook", url: "https://example.com/run" }],
    });
    const tv = renderApp("/dashboards/d-main?kiosk=tv");
    await screen.findByRole("heading", { level: 1, name: "Main" });
    const menu = await openMore(tv.user);
    expect(within(menu).getByRole("menuitem", { name: "Refresh" })).toBeTruthy();
    expect(within(menu).getByRole("menuitem", { name: "Runbook" })).toBeTruthy();
    tv.view.unmount();

    const alone = renderApp("/dashboards/d-main?viewPanel=p1");
    await screen.findByRole("heading", { level: 1, name: "Orders" });
    expect(screen.getByRole("button", { name: "Filter (2)" })).toBeTruthy();
    await alone.user.click(screen.getByRole("button", { name: "Links" }));
    expect(
      within(screen.getByRole("menu", { name: "Links" })).getByRole("menuitem", {
        name: "Runbook",
      }),
    ).toBeTruthy();
  });

  it("opens a sheet in groups, whose entries the arrow keys and Tab reach", async () => {
    setup("editor");
    const { user } = await open();
    const menu = await openMore(user);
    const sheet = screen.getByRole("dialog", { name: "More" });
    expect(sheet.contains(menu)).toBe(true);
    expect(
      within(menu)
        .getAllByRole("group")
        .map((group) => group.firstChild?.textContent),
    ).toEqual(["Time range: Last 6 hours", "View", "Share and export", "Dashboard"]);
    // The most used first, outside any group, and the first one has the focus.
    const items = within(menu).getAllByRole("menuitem");
    expect(items.slice(0, 2).map((item) => item.textContent)).toEqual(["Edit", "Share"]);
    expect(document.activeElement).toBe(items[0]);
    await user.keyboard("{End}");
    expect(document.activeElement).toBe(items.at(-1));
    await user.tab();
    expect(document.activeElement).toBe(within(sheet).getByRole("button", { name: "Close" }));
    await user.tab();
    expect(document.activeElement).toBe(items[0]);
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog", { name: "More" })).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "More" }));
  });

  it("applies a text typed in the sheet when it closes from the keyboard", async () => {
    const server = setup("viewer", { variables });
    const { user } = await open();
    await user.click(screen.getByRole("button", { name: "Filter (2)" }));
    await user.type(screen.getByRole("textbox", { name: "Search text" }), "late");
    await user.keyboard("{Escape}");
    await waitFor(() => {
      const call = server.calls.filter((c) => c.path.includes("/panels/")).at(-1);
      expect(call?.body).toMatchObject({ variables: { text: "late" } });
    });
  });

  it("stars the dashboard from the menu", async () => {
    setup("viewer");
    const { user } = await open();
    const entry = within(await openMore(user)).getByRole("menuitemcheckbox", { name: "Favorite" });
    expect(entry.getAttribute("aria-checked")).toBe("false");
    await user.click(entry);
    const again = await openMore(user);
    expect(
      within(again)
        .getByRole("menuitemcheckbox", { name: "Favorite" })
        .getAttribute("aria-checked"),
    ).toBe("true");
  });

  it("chooses the automatic refresh in a sheet and names it on the refresh button", async () => {
    setup("viewer", { refreshIntervals: [60] });
    const { user } = await open();
    const menu = await openMore(user);
    await user.click(within(menu).getByRole("menuitem", { name: /^Refresh automatically/ }));
    const sheet = screen.getByRole("dialog", { name: "Refresh automatically" });
    await pickOption(user, within(sheet).getByRole("combobox"), "Every minute");
    await user.keyboard("{Escape}");
    expect(
      screen.getByRole("button", { name: "Refresh, Refresh automatically: Every minute" }),
    ).toBeTruthy();
  });

  it("names a changed time range and changed values in the bar that saves them", async () => {
    setup("editor", { variables });
    const { user } = await open();
    await user.click(within(await openMore(user)).getByRole("menuitem", { name: "Edit" }));
    const bar = await screen.findByRole("region", { name: "Save" });
    expect(within(bar).getByText("No unsaved changes.")).toBeTruthy();
    await user.click(
      within(await openMore(user)).getByRole("menuitem", { name: "Move the time range back" }),
    );
    await user.keyboard("{Escape}");
    expect(within(bar).getByText("1 unsaved change: Time range.")).toBeTruthy();
    expect(within(bar).getByRole<HTMLButtonElement>("button", { name: "Save" }).disabled).toBe(
      false,
    );
    await user.click(screen.getByRole("button", { name: "Filter (2)" }));
    await pickOption(user, screen.getByRole("combobox", { name: "Environment" }), "test");
    await user.keyboard("{Escape}");
    expect(within(bar).getByText("2 unsaved changes: Time range, Variable values.")).toBeTruthy();
  });

  it("puts the time range and the values back on Discard, and stays in edit mode", async () => {
    const server = setup("editor", { variables });
    const { user, location } = await open();
    await user.click(within(await openMore(user)).getByRole("menuitem", { name: "Edit" }));
    const bar = await screen.findByRole("region", { name: "Save" });
    await user.click(
      within(await openMore(user)).getByRole("menuitem", { name: "Move the time range back" }),
    );
    await user.keyboard("{Escape}");
    await user.click(screen.getByRole("button", { name: "Filter (2)" }));
    await pickOption(user, screen.getByRole("combobox", { name: "Environment" }), "test");
    await user.keyboard("{Escape}");
    await user.click(within(bar).getByRole("button", { name: "Discard" }));
    expect(screen.queryByRole("dialog", { name: /unsaved changes/ })).toBeNull();
    await waitFor(() => expect(within(bar).getByText("No unsaved changes.")).toBeTruthy());
    expect(location().search).not.toHaveProperty("from");
    expect(screen.getByRole("button", { name: "Time range: Last 6 hours" })).toBeTruthy();
    await waitFor(() => {
      const call = server.calls.filter((c) => c.path.includes("/panels/")).at(-1);
      expect(call?.body).toMatchObject({ variables: { env: "prod" } });
    });
  });

  it("puts them back with the draft too, once the question is answered", async () => {
    setup("editor", { variables });
    const { user, location } = await open();
    await user.click(within(await openMore(user)).getByRole("menuitem", { name: "Edit" }));
    const bar = await screen.findByRole("region", { name: "Save" });
    await user.click(within(await openMore(user)).getByRole("menuitem", { name: "Add row" }));
    await user.click(
      within(await openMore(user)).getByRole("menuitem", { name: "Move the time range back" }),
    );
    await user.keyboard("{Escape}");
    expect(within(bar).getByText("2 unsaved changes: Settings, Time range.")).toBeTruthy();
    await user.click(within(bar).getByRole("button", { name: "Discard" }));
    const question = await screen.findByRole("dialog", {
      name: "Finish editing with unsaved changes?",
    });
    expect(location().search).toMatchObject({ from: "now-12h" });
    await user.click(within(question).getByRole("button", { name: "Discard" }));
    await waitFor(() => expect(screen.queryByRole("region", { name: "Save" })).toBeNull());
    expect(location().search).not.toHaveProperty("from");
  });

  it("edits from the menu, with Save and Discard in the bar and no badge beside the title", async () => {
    setup("editor", { variables });
    const { user } = await open();
    await user.click(within(await openMore(user)).getByRole("menuitem", { name: "Edit" }));
    const bar = await screen.findByRole("region", { name: "Save" });
    const save = within(bar).getByRole<HTMLButtonElement>("button", { name: "Save" });
    expect(save.disabled).toBe(true);
    expect(within(bar).getByText("No unsaved changes.")).toBeTruthy();
    expect(within(bar).queryByRole("button", { name: "Discard" })).toBeNull();
    expect(screen.getByRole("button", { name: "Filter (2)" })).toBeTruthy();
    // The state is still announced, only not drawn in the top bar.
    expect(document.querySelector(".dashboard__tag")).toBeNull();
    expect(screen.getByText("Editing").className).toBe("visually-hidden");

    await user.click(within(await openMore(user)).getByRole("menuitem", { name: "Add row" }));
    expect(within(bar).getByText("1 unsaved change: Settings.")).toBeTruthy();
    expect(save.disabled).toBe(false);
    // Discard asks first, as "Finish editing" does.
    await user.click(within(bar).getByRole("button", { name: "Discard" }));
    expect(
      await screen.findByRole("dialog", { name: "Finish editing with unsaved changes?" }),
    ).toBeTruthy();
  });
});
