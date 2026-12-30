import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IconButton } from "../../components/IconButton";
import {
  PhoneResultBar,
  ResultBar,
  type ResultBarProps,
  ResultFoot,
  SpokenLive,
  SpokenSize,
} from "./ResultBar";

/** The row above Explore's result (board Explore091, frames 9 and 12). */

const none = () => undefined;
const summarize = vi.fn();
type View = "result" | "inspect";
const ALL: ResultBarProps<View> = {
  views: {
    idBase: "views",
    tabs: [
      { key: "result", label: "Result" },
      { key: "inspect", label: "Inspect" },
    ],
    value: "result",
    onChange: none,
    panelIdOf: (key) => `views-${key}`,
  },
  size: "130 rows · 38 ms",
  live: "Live: updated now",
  look: {
    value: "table",
    options: [
      { value: "table", label: "Table" },
      { value: "bar", label: "Bar chart" },
    ],
    onChange: none,
  },
  steps: { count: 0, open: false, controls: undefined, onToggle: none, onAdd: none },
  onExport: none,
  summary: {
    button: <IconButton icon="sparkle" label="Summarize" onClick={summarize} />,
    entry: { key: "summarize", label: "Summarize", icon: "sparkle", onSelect: summarize },
  },
  onAdd: none,
  onLevelChange: none,
};
const names = () =>
  screen
    .getAllByRole("button")
    .map((one) => one.getAttribute("aria-label") ?? one.textContent?.trim());

describe("the row above the result", () => {
  it("has the views, the size, what it is drawn as, and the ways on in a named group", () => {
    render(<ResultBar {...ALL} />);
    expect(screen.getAllByRole("tab").map((one) => one.textContent)).toEqual(["Result", "Inspect"]);
    expect(screen.getByText("130 rows · 38 ms")).toBeTruthy();
    // Seen here, heard from an element of its own that stays when the row folds (SpokenLive).
    expect(screen.getByText("Live: updated now").getAttribute("aria-hidden")).toBe("true");
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.getByRole("combobox", { name: "Visualization" })).toBeTruthy();
    expect(names()).toEqual(["Add step", "Export…", "Summarize", "Add to dashboard…"]);
    const on = screen.getByRole("group", { name: "Go on with the result" });
    expect(within(on).getAllByRole("button")).toHaveLength(4);
  });

  it("leaves out what the person may not use", () => {
    render(<ResultBar {...ALL} onExport={undefined} summary={undefined} onAdd={undefined} />);
    expect(names()).toEqual(["Add step"]);
  });

  it("stands there before the first run, and says why it can not go on yet", async () => {
    const user = userEvent.setup();
    const onAdd = vi.fn();
    const onExport = vi.fn();
    render(
      <ResultBar
        {...ALL}
        views={undefined}
        look={undefined}
        size={null}
        live={null}
        summary={undefined}
        blocked="Not run yet"
        onAdd={onAdd}
        onExport={onExport}
      />,
    );
    expect(screen.queryByRole("tab")).toBeNull();
    expect(screen.getByText("Not run yet", { selector: "p" })).toBeTruthy();
    const add = screen.getByRole("button", { name: "Add to dashboard…" });
    expect(add.getAttribute("aria-disabled")).toBe("true");
    expect(add.title).toBe("Not run yet");
    // Blocked, both can still be reached with the keyboard.
    for (let i = 0; i < 3; i++) {
      await user.tab();
      await user.keyboard("{Enter}");
    }
    expect(document.activeElement).toBe(add);
    expect(onAdd).not.toHaveBeenCalled();
    expect(onExport).not.toHaveBeenCalled();
  });

  it("keeps the focus on the steps' button when the first step arrives", async () => {
    const user = userEvent.setup();
    const onAdd = vi.fn();
    const onToggle = vi.fn();
    const ref = createRef<HTMLButtonElement>();
    const steps = { ...ALL.steps, onAdd, onToggle, ref };
    const view = render(<ResultBar {...ALL} steps={steps} />);
    const button = screen.getByRole("button", { name: "Add step" });
    expect(button.getAttribute("aria-haspopup")).toBe("dialog");
    await user.click(button);
    expect(onAdd).toHaveBeenCalledTimes(1);
    view.rerender(
      <ResultBar {...ALL} steps={{ ...steps, count: 1, open: true, controls: "steps-card" }} />,
    );
    const toggle = screen.getByRole("button", { name: "Steps 1", pressed: true });
    expect(toggle).toBe(button);
    expect(document.activeElement).toBe(toggle);
    expect(ref.current).toBe(toggle);
    expect(toggle.getAttribute("aria-controls")).toBe("steps-card");
    expect(toggle.hasAttribute("aria-haspopup")).toBe(false);
    await user.keyboard("{Enter}");
    expect(onToggle).toHaveBeenCalledTimes(1);
  });
});

describe("the row above the result where it gets narrow", () => {
  let report: () => void = none;
  /** The room the page gives the row. */
  let room = 0;

  beforeEach(() => {
    room = 0;
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(callback: () => void) {
          report = callback;
        }
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
    vi.stubGlobal("requestAnimationFrame", (callback: () => void) => {
      callback();
      return 1;
    });
    // Every control is 100 px wide, without gaps; the row is as wide as the page gives it.
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (
      this: Element,
    ) {
      const needed = this.querySelectorAll(".toolbar-row__item").length * 100;
      const row = this.matches(".toolbar-row");
      const width = !row ? 0 : this.hasAttribute("data-measure") ? needed : room;
      return new DOMRect(0, 0, width, 32);
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  function narrow(width: number) {
    act(() => {
      room = width;
      report();
    });
  }

  it("folds Export and Summarize into More, and at last makes the tabs one select", async () => {
    const user = userEvent.setup();
    const onLevelChange = vi.fn();
    room = 2000;
    render(<ResultBar {...ALL} onLevelChange={onLevelChange} />);
    // Views, size, live, look, steps, More and the way to a dashboard.
    narrow(700);
    expect(names()).toEqual(["Add step", "More", "Add to dashboard…"]);
    expect(screen.getByText("130 rows · 38 ms")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "More" }));
    const menu = screen.getByRole("menu", { name: "More" });
    expect(within(menu).getByRole("menuitem", { name: "Export…" })).toBeTruthy();
    await user.click(within(menu).getByRole("menuitem", { name: "Summarize" }));
    expect(summarize).toHaveBeenCalledTimes(1);

    narrow(100);
    expect(onLevelChange).toHaveBeenLastCalledWith(5);
    expect(screen.queryByRole("tab")).toBeNull();
    expect(screen.getByRole("combobox", { name: "Result" })).toBeTruthy();
    expect(screen.queryByText("130 rows · 38 ms")).toBeNull();
    // Short on the screen, whole for screen readers.
    expect(screen.getByRole("button", { name: "Add step" }).textContent?.trim()).toBe("Step");
    expect(screen.getByRole("button", { name: "Add to dashboard…" }).textContent?.trim()).toBe(
      "To dashboard…",
    );
  });
});

describe("the row above the result on a phone", () => {
  it("is a select for the views, one for the look, and a menu with the ways on", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const onSelect = vi.fn();
    render(
      <PhoneResultBar
        views={{
          idBase: "views",
          tabs: [
            { key: "result", label: "Result · 11 nodes" },
            { key: "steps", label: "Steps 2" },
          ],
          value: "result",
          onChange,
        }}
        look={ALL.look}
        entries={[
          { key: "step", label: "Add step", onSelect },
          { key: "add", label: "Add to dashboard…", reason: "Not run yet", onSelect },
        ]}
      />,
    );
    const views = screen.getByRole("combobox", { name: "Result" });
    expect(views.textContent).toContain("Result · 11 nodes");
    expect(screen.getByRole("combobox", { name: "Visualization" })).toBeTruthy();
    await user.click(views);
    await user.click(screen.getByRole("option", { name: "Steps 2" }));
    expect(onChange).toHaveBeenCalledWith("steps");
    await user.click(screen.getByRole("button", { name: "Go on with the result" }));
    const blocked = screen.getByRole("menuitem", { name: /^Add to dashboard/ });
    expect(blocked.getAttribute("aria-disabled")).toBe("true");
    await user.click(screen.getByRole("menuitem", { name: "Add step" }));
    expect(onSelect).toHaveBeenCalledTimes(1);
  });
});

describe("the live state", () => {
  it("is one element for screen readers, whatever the row shows", () => {
    const view = render(<SpokenLive text={null} />);
    const status = screen.getByRole("status");
    expect(status.textContent).toBe("");
    view.rerender(<SpokenLive text="Live: updated now" />);
    expect(screen.getByRole("status")).toBe(status);
    expect(status.textContent).toBe("Live: updated now");
  });
});

describe("the size of a result", () => {
  it("stands at the foot with the live state", () => {
    const view = render(<ResultFoot size="130 rows · 38 ms" live="Live: updated now" />);
    expect(view.container.textContent).toBe("130 rows · 38 ms·Live: updated now");
    view.rerender(<ResultFoot size={null} live={null} />);
    expect(view.container.textContent).toBe("");
  });

  it("is said once per run", () => {
    const view = render(<SpokenSize run={undefined} text={null} />);
    const said = () => view.container.textContent;
    expect(said()).toBe("");
    view.rerender(<SpokenSize run={1} text={null} />);
    expect(said()).toBe("");
    view.rerender(<SpokenSize run={1} text="130 rows, 38 milliseconds" />);
    expect(said()).toBe("130 rows, 38 milliseconds");
    // A live result grows without another word.
    view.rerender(<SpokenSize run={1} text="131 rows, 38 milliseconds" />);
    expect(said()).toBe("130 rows, 38 milliseconds");
    view.rerender(<SpokenSize run={2} text="4 rows, 12 milliseconds" />);
    expect(said()).toBe("4 rows, 12 milliseconds");
  });
});
