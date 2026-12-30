import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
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

  const nothing = () => undefined;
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
});
