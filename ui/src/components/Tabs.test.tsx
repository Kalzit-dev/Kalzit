import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PHONE_QUERY } from "../styles/breakpoints";
import { chooseOption } from "../test/select";
import { revealInRow, TabLinks, TabPanel, Tabs } from "./Tabs";

const TABS = [
  { key: "one", label: "One" },
  { key: "two", label: "Two" },
  { key: "three", label: "Three" },
] as const;

type Key = (typeof TABS)[number]["key"];

function Harness() {
  const [value, setValue] = useState<Key>("one");
  return (
    <>
      <Tabs label="Parts" idBase="parts" tabs={TABS} value={value} onChange={setValue} />
      <TabPanel idBase="parts" value={value}>
        <p>Panel {value}</p>
      </TabPanel>
    </>
  );
}

/** Tabs that are pages. */
function Nav() {
  return (
    <TabLinks
      label="Bereiche"
      items={[
        { key: "rules", label: "Regeln", to: "/rules", count: 4 },
        { key: "runs", label: "Läufe", to: "/reports/$id/runs", params: { id: "r1" } },
      ]}
    />
  );
}

/** Page links where the pages below a tab count too: `/admin` and the more specific `/admin/users`. */
function Below() {
  return (
    <TabLinks
      label="Verwaltung"
      exact={false}
      items={[
        { key: "admin", label: "Übersicht", to: "/admin" },
        { key: "users", label: "Benutzer", to: "/admin/users" },
      ]}
    />
  );
}

/** `Nav` in a memory router at `/rules`. */
function renderTabLinks() {
  const root = createRootRoute({ component: Outlet });
  const pages = ["/rules", "/reports/$id/runs"].map((path) =>
    createRoute({ getParentRoute: () => root, path, component: Nav }),
  );
  const router = createRouter({
    routeTree: root.addChildren(pages),
    history: createMemoryHistory({ initialEntries: ["/rules"] }),
  });
  render(<RouterProvider router={router} />);
  return router;
}

/** Small tabs with counts and one that cannot be chosen. */
function Counted() {
  const [value, setValue] = useState<"a" | "b" | "c">("a");
  return (
    <Tabs
      label="Ergebnis"
      idBase="result"
      size="small"
      tabs={[
        { key: "a", label: "Tabelle", count: 12 },
        { key: "b", label: "Graph", disabled: true },
        { key: "c", label: "Fehler", count: 0 },
      ]}
      value={value}
      onChange={setValue}
    />
  );
}

describe("Tabs", () => {
  it("points each tab at its own panel where all of them stay mounted", () => {
    render(
      <Tabs
        label="Parts"
        idBase="parts"
        tabs={TABS}
        value="one"
        onChange={() => undefined}
        panelIdOf={(key) => `parts-${key}`}
      />,
    );
    const panels = screen.getAllByRole("tab").map((tab) => tab.getAttribute("aria-controls"));
    expect(panels).toEqual(["parts-one", "parts-two", "parts-three"]);
  });

  it("is one select with the same name and choices where a toolbar asks for it", async () => {
    const chosen = vi.fn();
    render(
      <Tabs label="Parts" idBase="parts" tabs={TABS} value="one" onChange={chosen} asSelect />,
    );
    expect(screen.queryByRole("tab")).toBeNull();
    const select = screen.getByRole("combobox", { name: "Parts" });
    expect(select.textContent).toContain("One");
    await userEvent.click(select);
    await userEvent.click(screen.getByRole("option", { name: "Two" }));
    expect(chosen).toHaveBeenCalledWith("two");
  });

  it("names the tab set and marks the chosen tab, tied to its panel", () => {
    render(<Harness />);
    expect(screen.getByRole("tablist", { name: "Parts" })).toBeTruthy();
    const one = screen.getByRole("tab", { name: "One" });
    expect(one.getAttribute("aria-selected")).toBe("true");
    expect(one.getAttribute("tabindex")).toBe("0");
    expect(screen.getByRole("tab", { name: "Two" }).getAttribute("tabindex")).toBe("-1");
    const panel = screen.getByRole("tabpanel", { name: "One" });
    expect(panel.getAttribute("aria-labelledby")).toBe(one.id);
    expect(one.getAttribute("aria-controls")).toBe(panel.id);
  });

  it("chooses a tab on a click", async () => {
    render(<Harness />);
    await userEvent.click(screen.getByRole("tab", { name: "Two" }));
    expect(screen.getByRole("tab", { name: "Two" }).getAttribute("aria-selected")).toBe("true");
    expect(screen.getByText("Panel two")).toBeTruthy();
  });

  it("moves with the arrow keys, Home and End, and focuses the chosen tab", () => {
    render(<Harness />);
    const list = screen.getByRole("tablist");
    fireEvent.keyDown(list, { key: "ArrowLeft" });
    expect(screen.getByRole("tab", { name: "Three" }).getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(screen.getByRole("tab", { name: "Three" }));
    fireEvent.keyDown(list, { key: "ArrowRight" });
    expect(screen.getByRole("tab", { name: "One" }).getAttribute("aria-selected")).toBe("true");
    fireEvent.keyDown(list, { key: "End" });
    expect(screen.getByText("Panel three")).toBeTruthy();
    fireEvent.keyDown(list, { key: "Home" });
    expect(screen.getByText("Panel one")).toBeTruthy();
  });

  it("scrolls a row that scrolls sideways to show a tab whole, and leaves a row that fits", () => {
    const row = (scrollWidth: number) => {
      const list = document.createElement("div");
      Object.defineProperty(list, "scrollWidth", { value: scrollWidth });
      Object.defineProperty(list, "clientWidth", { value: 300 });
      list.getBoundingClientRect = () => new DOMRect(0, 0, 300, 32);
      return list;
    };
    const tab = (left: number, width: number) => {
      const element = document.createElement("button");
      element.getBoundingClientRect = () => new DOMRect(left, 0, width, 32);
      return element;
    };
    // A tab past the right edge: the row moves left by what is cut.
    const narrow = row(600);
    revealInRow(narrow, tab(280, 80));
    expect(narrow.scrollLeft).toBe(60);
    // A tab before the left edge: the row moves back by what is cut.
    revealInRow(narrow, tab(-20, 80));
    expect(narrow.scrollLeft).toBe(40);
    // A tab in view stays where it is.
    revealInRow(narrow, tab(100, 80));
    expect(narrow.scrollLeft).toBe(40);
    // A row that fits never scrolls.
    const wide = row(300);
    revealInRow(wide, tab(280, 80));
    expect(wide.scrollLeft).toBe(0);
  });

  it("draws pages as a named navigation of links, the current one marked", async () => {
    const user = userEvent.setup();
    const router = renderTabLinks();
    const nav = await screen.findByRole("navigation", { name: "Bereiche" });
    expect(nav.className).toBe("tabs");
    const rules = within(nav).getByRole("link", { name: "Regeln 4" });
    expect(rules.getAttribute("aria-current")).toBe("page");
    const runs = within(nav).getByRole("link", { name: "Läufe" });
    expect(runs.getAttribute("href")).toBe("/reports/r1/runs");
    expect(runs.getAttribute("aria-current")).toBeNull();
    await user.click(runs);
    await waitFor(() => expect(router.state.location.pathname).toBe("/reports/r1/runs"));
    const now = await screen.findByRole("link", { name: "Läufe" });
    await waitFor(() => expect(now.getAttribute("aria-current")).toBe("page"));
  });

  it("passes over a tab that cannot be chosen, shows counts, and has a small size", () => {
    render(<Counted />);
    const list = screen.getByRole("tablist", { name: "Ergebnis" });
    expect(list.className).toBe("tabs tabs--small");
    const table = screen.getByRole("tab", { name: "Tabelle 12" });
    expect(table.querySelector(".tabs__count")?.textContent).toBe("12");
    expect((screen.getByRole("tab", { name: "Graph" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.keyDown(list, { key: "ArrowRight" });
    expect(screen.getByRole("tab", { name: "Fehler 0" }).getAttribute("aria-selected")).toBe(
      "true",
    );
    fireEvent.keyDown(list, { key: "ArrowLeft" });
    expect(table.getAttribute("aria-selected")).toBe("true");
    fireEvent.keyDown(list, { key: "End" });
    expect(screen.getByRole("tab", { name: "Fehler 0" }).getAttribute("aria-selected")).toBe(
      "true",
    );
  });

  it("stands in a frame with icons, and is read out whole where a phone shows it short", () => {
    render(
      <Tabs
        label="Places"
        idBase="places"
        appearance="frame"
        tabs={[
          { key: "file", label: "File", icon: "file" },
          { key: "log", label: "Server log", icon: "log", short: "Log" },
        ]}
        value="file"
        onChange={() => undefined}
      />,
    );
    expect(screen.getByRole("tablist", { name: "Places" }).className).toBe("tabs tabs--frame");
    expect(screen.getByRole("tab", { name: "File" }).querySelector(".icon")).not.toBeNull();
    const log = screen.getByRole("tab", { name: "Server log" });
    expect(log.querySelector(".tabs__short")?.textContent).toBe("Log");
  });
});

describe("Tabs on a phone (phone audit D1)", () => {
  /** How wide the tabs are on one line against the 200 px of their row. */
  let needed = 400;
  // Every observer the row and the select set up: a resize calls them all.
  const observers: ((entries: ResizeObserverEntry[]) => void)[] = [];
  // What the observers watch.
  const watched: Element[] = [];
  const resized = () => {
    act(() => {
      for (const callback of observers) callback([]);
    });
  };

  function onAPhone() {
    needed = 400;
    observers.length = 0;
    watched.length = 0;
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query === PHONE_QUERY,
      media: query,
      addEventListener() {},
      removeEventListener() {},
    }));
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function (
      this: HTMLElement,
    ) {
      return this.classList.contains("tabs") ? 200 : 0;
    });
    vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockImplementation(function (
      this: HTMLElement,
    ) {
      return this.classList.contains("tabs") ? needed : 0;
    });
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(callback: (entries: ResizeObserverEntry[]) => void) {
          observers.push(callback);
        }
        observe(target: Element) {
          watched.push(target);
        }
        unobserve() {}
        disconnect() {}
      },
    );
  }

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("becomes one select named as the tab set where the row is cut, and tabs again where it fits", () => {
    onAPhone();
    render(<Harness />);
    const select = screen.getByRole("combobox", { name: "Parts" });
    expect(select.textContent).toContain("One");
    expect(document.querySelector(".tabs")?.hasAttribute("data-collapsed")).toBe(true);
    // The hidden row and the select are one block of the layout around them (one gap, not two).
    const fit = document.querySelector(".tabs-fit");
    expect(fit?.contains(document.querySelector(".tabs"))).toBe(true);
    expect(fit?.contains(select)).toBe(true);
    // A choice in the select is a choice of tab: its panel shows.
    chooseOption(select, "Three");
    expect(screen.getByText("Panel three")).toBeTruthy();
    // Room for the row again: the tabs come back and the select goes.
    needed = 150;
    resized();
    expect(screen.queryByRole("combobox", { name: "Parts" })).toBeNull();
    expect(document.querySelector(".tabs")?.hasAttribute("data-collapsed")).toBe(false);
    expect(document.querySelector(".tabs-fit")).toBeNull();
    expect(screen.getByRole("tab", { name: "Three" }).getAttribute("aria-selected")).toBe("true");
  });

  it("names the other tabs' counts under the select on request", () => {
    onAPhone();
    const tabs = [
      { key: "org", label: "Link" },
      { key: "public", label: "Public link", count: 2 },
      { key: "snapshot", label: "Snapshot", count: 1 },
    ];
    const set = (value: string, showCounts: boolean) => (
      <Tabs
        label="Ways"
        idBase="ways"
        tabs={tabs}
        value={value}
        onChange={() => undefined}
        showCounts={showCounts}
      />
    );
    const { rerender } = render(set("org", true));
    expect(screen.getByText("Public link 2 · Snapshot 1")).toBeTruthy();
    // The chosen tab's count stands in the select itself.
    rerender(set("public", true));
    expect(screen.getByText("Snapshot 1")).toBeTruthy();
    rerender(set("org", false));
    expect(document.querySelector(".tabs-counts")).toBeNull();
  });

  it("measures again when a tab grows while the row keeps its size", () => {
    onAPhone();
    needed = 150;
    render(<Harness />);
    const row = document.querySelector(".tabs");
    expect(watched).toContain(row);
    for (const tab of screen.getAllByRole("tab")) {
      expect(watched).toContain(tab);
    }
    // A tab's font arrives and it widens: the row is cut now and turns into the select.
    needed = 400;
    resized();
    expect(screen.getByRole("combobox", { name: "Parts" })).toBeTruthy();
  });

  it("keeps the tabs where they fit on a phone", () => {
    onAPhone();
    needed = 150;
    render(<Harness />);
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(screen.getByRole("tablist", { name: "Parts" })).toBeTruthy();
  });

  it("takes the page links' select from the current address and opens the chosen page", async () => {
    onAPhone();
    const router = renderTabLinks();
    const select = await screen.findByRole("combobox", { name: "Bereiche" });
    expect(select.textContent).toContain("Regeln (4)");
    chooseOption(select, "Läufe");
    await waitFor(() => expect(router.state.location.pathname).toBe("/reports/r1/runs"));
  });

  it("marks the most specific page in the select where pages below a tab count too", async () => {
    onAPhone();
    const root = createRootRoute({ component: Outlet });
    const pages = ["/admin", "/admin/users"].map((path) =>
      createRoute({ getParentRoute: () => root, path, component: Below }),
    );
    const router = createRouter({
      routeTree: root.addChildren(pages),
      history: createMemoryHistory({ initialEntries: ["/admin/users"] }),
    });
    render(<RouterProvider router={router} />);
    const select = await screen.findByRole("combobox", { name: "Verwaltung" });
    expect(select.textContent).toContain("Benutzer");
  });
});
