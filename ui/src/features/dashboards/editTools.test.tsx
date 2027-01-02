import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installFakeServer, TEST_USER } from "../../test/fakeServer";
import { renderApp } from "../../test/renderApp";
import { EditTools } from "./EditTools";
import { emptyModel } from "./model";
import { RefreshControl } from "./RefreshControl";
import { addDashboard } from "./test/fakeDashboards";

/** The tools of the dashboard while editing (board DashboardTopbar, frame 5). */

const buttons = (row: HTMLElement) =>
  within(row)
    .getAllByRole("button")
    .map((one) => one.getAttribute("aria-label") ?? one.textContent);

describe("the dashboard's tools while editing", () => {
  function open(refreshSeconds = 0) {
    const server = installFakeServer({
      signedIn: true,
      user: {
        ...TEST_USER,
        isServerAdmin: false,
        orgs: [{ id: "o1", name: "Org", role: "editor" }],
      },
    });
    addDashboard(server.areas.dashboards, "d-main", { ...emptyModel("Main"), refreshSeconds });
    return renderApp("/dashboards/d-main?edit=true");
  }

  it("stand in the board's order, Save last and blocked until something changed", async () => {
    open();
    const tools = await screen.findByRole("group", { name: "Edit dashboard" });
    expect(buttons(tools)).toEqual([
      expect.stringMatching(/^Time range/),
      "Refresh",
      "Refresh automatically",
      "Add",
      "Settings",
      "Finish editing",
      "Save dashboard",
      "More",
    ]);
    const save = within(tools).getByRole("button", { name: "Save dashboard" });
    expect(save).toHaveProperty("disabled", true);
    expect(save.className).not.toContain("button--primary");
  });

  it("have in More what the row of the view has as buttons", async () => {
    const { user } = open();
    const tools = await screen.findByRole("group", { name: "Edit dashboard" });
    await user.click(within(tools).getByRole("button", { name: "More" }));
    const names = within(screen.getByRole("menu", { name: "More" }))
      .getAllByRole("menuitem")
      .map((item) => item.textContent ?? "");
    for (const [at, name] of [
      "Move the time range back",
      "Move the time range forward",
      "Zoom out",
      "Share",
      "Copy link with time range",
    ].entries()) {
      expect(names[at]).toContain(name);
    }
    expect(names.some((name) => name.includes("Kiosk mode"))).toBe(true);
    expect(names).not.toContain("Settings");
  });
});

describe("filters below the tools", () => {
  let below = false;
  const reports = new Set<() => void>();
  beforeEach(() => {
    below = false;
    vi.stubGlobal(
      "ResizeObserver",
      class {
        report: () => void;
        constructor(callback: ResizeObserverCallback) {
          this.report = () => callback([], this as unknown as ResizeObserver);
          reports.add(this.report);
        }
        observe() {}
        unobserve() {}
        disconnect() {
          reports.delete(this.report);
        }
      },
    );
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
      callback(0);
      return 0;
    });
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (
      this: Element,
    ) {
      const start = this.matches(".dash-toolbar__start");
      return new DOMRect(0, start && below ? 40 : 0, start ? 200 : 0, 32);
    });
  });
  afterEach(() => {
    reports.clear();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("come after them for Tab too, and keep the focus and an open list as they move", async () => {
    const server = installFakeServer({ signedIn: true, user: TEST_USER });
    addDashboard(server.areas.dashboards, "d-main", {
      ...emptyModel("Main"),
      variables: [{ name: "env", label: "Environment", type: "custom", options: ["prod", "test"] }],
    });
    const { user } = renderApp("/dashboards/d-main");
    const filter = await screen.findByRole("combobox", { name: "Environment" });
    const toolsFirst = () =>
      (screen
        .getByRole("button", { name: "Refresh" })
        .compareDocumentPosition(screen.getByRole("combobox", { name: "Environment" })) &
        Node.DOCUMENT_POSITION_FOLLOWING) !==
      0;
    const move = (to: boolean) =>
      act(() => {
        below = to;
        for (const report of [...reports]) report();
      });
    expect(toolsFirst()).toBe(false);
    await user.click(filter);
    expect(filter.getAttribute("aria-expanded")).toBe("true");
    const focused = document.activeElement;
    move(true);
    expect(toolsFirst()).toBe(true);
    expect(screen.getByRole("combobox", { name: "Environment" })).toBe(filter);
    expect(filter.getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement).toBe(focused);
    move(false);
    expect(toolsFirst()).toBe(false);
    expect(filter.getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement).toBe(focused);
  });
});

const nothing = () => undefined;

/** The tools with a refresh that can be switched, also from More while it is folded there. */
function Switched({ start, busy = false }: { start: number; busy?: boolean }) {
  const [seconds, setSeconds] = useState(start);
  return (
    <EditTools
      time={(short) => <button type="button">{short ? "6 hours" : "Last 6 hours"}</button>}
      refresh={(short) => (
        <RefreshControl
          onRefresh={nothing}
          seconds={seconds}
          onSeconds={setSeconds}
          busy={busy}
          compact
          joined={short}
        />
      )}
      refreshRuns={seconds > 0}
      onSettings={nothing}
      onLeave={nothing}
      onSave={nothing}
      savable
      more={(folded) =>
        folded.refresh ? [{ key: "auto", label: "Start", onSelect: () => setSeconds(30) }] : []
      }
    />
  );
}

let room = 1000;
let report: () => void = () => undefined;

describe("the tools fold", () => {
  beforeEach(() => {
    room = 1000;
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(callback: () => void) {
          report = callback;
        }
        observe() {}
        disconnect() {}
      },
    );
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
      callback(0);
      return 0;
    });
    // As wide as its controls: 40 px each and 10 px for every letter.
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (
      this: Element,
    ) {
      const needed = [...this.querySelectorAll("button")].reduce(
        (sum, one) => sum + 40 + 10 * (one.textContent ?? "").length,
        0,
      );
      const width = !this.matches(".toolbar-row")
        ? 0
        : this.hasAttribute("data-measure")
          ? needed
          : room;
      return new DOMRect(0, 0, width, 32);
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  function show(seconds: number) {
    const more = vi.fn(() => []);
    render(
      <EditTools
        time={(short) => <button type="button">{short ? "6 hours" : "Last 6 hours"}</button>}
        refresh={(short) => (
          <RefreshControl
            onRefresh={nothing}
            seconds={seconds}
            onSeconds={nothing}
            live="off"
            onLive={nothing}
            compact
            joined={short}
          />
        )}
        refreshRuns={seconds > 0}
        add={(short) => <button type="button">{short ? "+" : "Add"}</button>}
        onSettings={nothing}
        onLeave={nothing}
        onSave={nothing}
        savable
        more={more}
      />,
    );
    return more;
  }
  /** Opens the menu of the focused button and chooses an entry, all with the keyboard. */
  async function choose(user: ReturnType<typeof userEvent.setup>, name: string) {
    await user.keyboard("{Enter}");
    const items = screen.getByRole("menu").querySelectorAll<HTMLElement>('[role^="menuitem"]');
    const item = [...items].find((one) => one.textContent === name);
    act(() => item?.focus());
    expect(document.activeElement?.textContent).toBe(name);
    await user.keyboard("{Enter}");
    expect(screen.queryByRole("menu")).toBeNull();
  }
  const focused = () => document.activeElement?.getAttribute("aria-label");
  const narrow = (width: number) =>
    act(() => {
      room = width;
      report();
    });
  const shown = () => screen.getAllByRole("button").map((one) => one.textContent);

  it("in two steps, and an idle refresh goes into More with the settings", () => {
    const more = show(0);
    expect(shown()).toEqual([
      "Last 6 hours",
      "",
      "",
      "Add",
      "Settings",
      "Finish editing",
      "Save dashboard",
      "",
    ]);
    narrow(740);
    expect(shown()).toEqual(["6 hours", "", "", "Add", "", "Finish editing", "Save dashboard", ""]);
    expect(more).toHaveBeenLastCalledWith({ refresh: false, settings: false });
    narrow(450);
    expect(shown()).toEqual(["6 hours", "+", "Finish", "Save", ""]);
    expect(screen.getByRole("button", { name: "Finish editing" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Save dashboard" })).toBeTruthy();
    expect(more).toHaveBeenLastCalledWith({ refresh: true, settings: true });
  });

  it("but what runs stays in the row, as one button with its menu", async () => {
    const user = userEvent.setup();
    const more = show(30);
    narrow(450);
    expect(shown()).toEqual(["6 hours", "30s", "+", "Finish", "Save", ""]);
    expect(more).toHaveBeenLastCalledWith({ refresh: false, settings: true });
    await user.click(screen.getByRole("button", { name: /^Refresh automatically: / }));
    const menu = screen.getByRole("menu");
    expect(within(menu).getAllByRole("menuitem")[0]?.textContent).toBe("Refresh");
    expect(within(menu).getAllByRole("menuitemradio").length).toBeGreaterThan(1);
  });

  it("and turn the icon of that one button while the queries run", () => {
    render(<Switched start={30} busy />);
    narrow(450);
    const one = screen.getByRole("button", { name: /^Refresh automatically: / });
    expect(one.getAttribute("aria-busy")).toBe("true");
  });

  it("keep the focus on refresh when it is switched on and off at the first step", async () => {
    const user = userEvent.setup();
    render(<Switched start={0} />);
    narrow(660);
    expect(shown()).toContain("6 hours");
    const menu = screen.getByRole("button", { name: "Refresh automatically" });
    act(() => menu.focus());
    await choose(user, "Every 30 seconds");
    expect(focused()).toMatch(/^Refresh automatically: /);
    expect(document.activeElement).toBe(menu);
    await choose(user, "Auto refresh off");
    expect(focused()).toBe("Refresh automatically");
    expect(document.activeElement).toBe(menu);
  });

  it("take the focus to More when refresh folds away, and leave it there after", async () => {
    const user = userEvent.setup();
    render(<Switched start={30} />);
    narrow(410);
    expect(shown()).toContain("Finish");
    act(() => screen.getByRole("button", { name: /^Refresh automatically: / }).focus());
    await choose(user, "Auto refresh off");
    expect(screen.queryByRole("button", { name: /^Refresh/ })).toBeNull();
    expect(focused()).toBe("More");
    await choose(user, "Start");
    expect(screen.getByRole("button", { name: /^Refresh automatically: / })).toBeTruthy();
    expect(focused()).toBe("More");
  });
});

describe("the tools of the view in a narrow row", () => {
  let width = 1000;
  const reports = new Set<() => void>();
  beforeEach(() => {
    width = 1000;
    vi.stubGlobal(
      "ResizeObserver",
      class {
        report: () => void;
        constructor(callback: ResizeObserverCallback) {
          this.report = () => callback([], this as unknown as ResizeObserver);
          reports.add(this.report);
        }
        observe() {}
        unobserve() {}
        disconnect() {
          reports.delete(this.report);
        }
      },
    );
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
      callback(0);
      return 0;
    });
    // Every button is 40 px wide, without gaps; the row is as wide as the page gives it.
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (
      this: Element,
    ) {
      const own = this.matches("button") ? 1 : this.querySelectorAll("button").length;
      return new DOMRect(0, 0, this.matches(".dash-toolbar") ? width : own * 40, 32);
    });
  });
  afterEach(() => {
    reports.clear();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("puts the steps of the range into More, then Share too, and takes them back", async () => {
    const server = installFakeServer({ signedIn: true, user: TEST_USER });
    addDashboard(server.areas.dashboards, "d-main", emptyModel("Main"));
    const { user } = renderApp("/dashboards/d-main");
    await screen.findAllByRole("button", { name: "Edit" });
    const resize = async (to: number) => {
      await act(async () => {
        width = to;
        for (const report of [...reports]) report();
      });
    };
    const inMore = async (name: string) => {
      await user.click(screen.getByRole("button", { name: "More" }));
      const found = screen.queryByRole("menuitem", { name: new RegExp(`^${name}`) }) !== null;
      await user.keyboard("{Escape}");
      return found;
    };
    const back = "Move the time range back";
    // The name goes on with the shortcut.
    const backButton = { name: new RegExp(`^${back}`) };
    expect(screen.getByRole("button", backButton)).toBeTruthy();
    expect(await inMore(back)).toBe(false);

    // Range with three steps, refresh, Share, View, Edit and More: 440 px.
    await resize(400);
    expect(screen.queryByRole("button", backButton)).toBeNull();
    expect(screen.getByRole("button", { name: "Share" })).toBeTruthy();
    expect(await inMore(back)).toBe(true);
    expect(await inMore("Share")).toBe(false);

    await resize(300);
    expect(screen.queryByRole("button", { name: "Share" })).toBeNull();
    expect(await inMore("Share")).toBe(true);

    await resize(1000);
    expect(screen.getByRole("button", backButton)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Share" })).toBeTruthy();
    expect(await inMore(back)).toBe(false);
  });
});
