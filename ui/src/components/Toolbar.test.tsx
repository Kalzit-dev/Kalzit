import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Fragment, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Button } from "./Button";
import { IconButton } from "./IconButton";
import { SplitButton } from "./SplitButton";
import { Toolbar, ToolbarDivider, ToolbarGroup, ToolbarItem } from "./Toolbar";
import { nextLevel } from "./toolbarSteps";

/** The room the page gives the row; every control is 100 px wide, a short one 40, no gaps. */
let room = 1000;
let report: (() => void) | undefined;

function widthOfRow(bar: Element): number {
  let sum = 0;
  for (const item of bar.querySelectorAll(".toolbar-row__item")) {
    const short = item.matches(".toolbar-row__more") || item.querySelector("[data-short]") !== null;
    sum += short ? 40 : 100;
  }
  return sum;
}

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
  vi.stubGlobal("requestAnimationFrame", (callback: () => void) => {
    callback();
    return 1;
  });
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    const row = this.matches(".toolbar-row");
    const width = !row ? 0 : this.hasAttribute("data-measure") ? widthOfRow(this) : room;
    return new DOMRect(0, 0, width, 32);
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const resize = (width: number) =>
  act(() => {
    room = width;
    report?.();
  });

const onOpen = vi.fn();

function WorkBar({ onLevelChange }: { onLevelChange?: (level: number) => void }) {
  const [history, setHistory] = useState(false);
  const toggle = () => setHistory(!history);
  return (
    <Toolbar label="Query" moreLabel="More" onLevelChange={onLevelChange}>
      <ToolbarGroup>
        <ToolbarItem shrink>
          <Button>Source</Button>
        </ToolbarItem>
        <ToolbarItem fold={1}>
          <span>Saved just now</span>
        </ToolbarItem>
      </ToolbarGroup>
      <ToolbarGroup align="end">
        <Fragment key="icons">
          <ToolbarItem fold={2} menuEntry={{ key: "open", label: "Open", onSelect: onOpen }}>
            <IconButton icon="folder" label="Open" onClick={onOpen} />
          </ToolbarItem>
          <ToolbarItem
            fold={2}
            menuEntry={{
              kind: "checkbox",
              key: "history",
              label: "History",
              checked: history,
              onSelect: toggle,
            }}
          >
            <IconButton icon="history" label="History" pressed={history} onClick={toggle} />
          </ToolbarItem>
        </Fragment>
        <ToolbarItem shortFrom={3}>
          {(short) => (
            <Button aria-label="Run query" data-short={short ? "" : undefined}>
              {short ? "Run" : "Run query"}
            </Button>
          )}
        </ToolbarItem>
      </ToolbarGroup>
    </Toolbar>
  );
}

const names = () =>
  screen.getAllByRole("button").map((b) => b.getAttribute("aria-label") ?? b.textContent);

describe("Toolbar", () => {
  it("is a named group, no toolbar: every control is a tab stop, the arrow keys do nothing", async () => {
    const user = userEvent.setup();
    render(<WorkBar />);
    expect(screen.getByRole("group", { name: "Query" })).toBeTruthy();
    expect(screen.queryByRole("toolbar")).toBeNull();
    for (const name of ["Source", "Open", "History", "Run query"]) {
      await user.tab();
      expect(document.activeElement).toBe(screen.getByRole("button", { name }));
    }
    await user.keyboard("{ArrowLeft}");
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Run query" }));
  });

  it("folds step by step as it gets narrow, and back when there is room", () => {
    const level = vi.fn();
    render(<WorkBar onLevelChange={level} />);
    expect(names()).toEqual(["Source", "Open", "History", "Run query"]);
    expect(level).toHaveBeenLastCalledWith(0);
    resize(450);
    expect(screen.queryByText("Saved just now")).toBeNull();
    expect(names()).toEqual(["Source", "Open", "History", "Run query"]);
    resize(390);
    expect(names()).toEqual(["Source", "More", "Run query"]);
    resize(200);
    expect(screen.getByRole("button", { name: "Run query" }).textContent).toBe("Run");
    expect(level).toHaveBeenLastCalledWith(3);
    resize(500);
    expect(names()).toEqual(["Source", "Open", "History", "Run query"]);
    expect(screen.getByText("Saved just now")).toBeTruthy();
    expect(level).toHaveBeenLastCalledWith(0);
  });

  it("has what it folded in More, under the same name, a pressed button with a check", async () => {
    const user = userEvent.setup();
    render(<WorkBar />);
    await user.click(screen.getByRole("button", { name: "History" }));
    resize(390);
    await user.click(screen.getByRole("button", { name: "More" }));
    const item = screen.getByRole("menuitemcheckbox", { name: "History" });
    expect(item.getAttribute("aria-checked")).toBe("true");
    await user.click(item);
    resize(500);
    expect(screen.getByRole("button", { name: "History", pressed: false })).toBeTruthy();
  });

  it("keeps the focus: into More with the control that folds, and back out", () => {
    render(<WorkBar />);
    screen.getByRole("button", { name: "History" }).focus();
    resize(390);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "More" }));
    resize(500);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Open" }));
  });

  it("keeps the focus on a control whose short form is another element", () => {
    const entries = [{ key: "saveAs", label: "Save as", onSelect: vi.fn() }];
    render(
      <Toolbar moreLabel="More">
        <ToolbarGroup>
          <ToolbarItem fold={1} menuEntry={{ key: "open", label: "Open", onSelect: onOpen }}>
            <IconButton icon="folder" label="Open" onClick={onOpen} />
          </ToolbarItem>
          <ToolbarItem shortFrom={2}>
            {(short) =>
              short ? (
                <SplitButton
                  icon="save"
                  aria-label="Save"
                  data-short=""
                  menuLabel="More ways to save"
                  entries={entries}
                />
              ) : (
                <SplitButton menuLabel="More ways to save" entries={entries}>
                  Save
                </SplitButton>
              )
            }
          </ToolbarItem>
        </ToolbarGroup>
      </Toolbar>,
    );
    const before = screen.getByRole("button", { name: "Save" });
    before.focus();
    resize(100);
    const short = screen.getByRole("button", { name: "Save" });
    expect(names()).toEqual(["More", "Save", "More ways to save"]);
    expect(short).not.toBe(before);
    expect(document.activeElement).toBe(short);
    resize(500);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Save" }));
    expect(names()).toEqual(["Open", "Save", "More ways to save"]);
  });

  it("names only a part of the row where that part has the label", () => {
    render(
      <Toolbar moreLabel="More">
        <ToolbarGroup>
          <Button>Result</Button>
        </ToolbarGroup>
        <ToolbarGroup align="end" label="Next steps">
          <Button>Export</Button>
          <ToolbarDivider />
        </ToolbarGroup>
      </Toolbar>,
    );
    const group = screen.getByRole("group");
    expect(group.getAttribute("aria-label")).toBe("Next steps");
    expect(group.contains(screen.getByRole("button", { name: "Export" }))).toBe(true);
    expect(group.contains(screen.getByRole("button", { name: "Result" }))).toBe(false);
  });
});

describe("nextLevel", () => {
  const at = (level: number, needed: number, available: number, known: [number, number][] = []) =>
    nextLevel({ available, needed, level, last: 3, known: new Map(known) });

  it("goes up while the row is too wide, never past the last step", () => {
    expect(at(0, 500, 400)).toBe(1);
    expect(at(3, 500, 400)).toBe(3);
    // A fraction of a pixel is no reason to fold.
    expect(at(0, 400.4, 400)).toBe(0);
  });

  it("goes down only where the step before fits, or was never seen", () => {
    expect(at(1, 300, 400, [[0, 450]])).toBe(1);
    expect(at(1, 300, 460, [[0, 450]])).toBe(0);
    expect(at(1, 300, 400)).toBe(0);
  });

  it("forgets the other steps when a word got wider, and settles again", () => {
    // The real widths of the steps now; the first one was 450 before.
    const widths = [470, 330];
    const known = new Map([
      [0, 450],
      [1, 300],
    ]);
    const path = [1];
    for (let i = 0; i < 6; i++) {
      const level = path.at(-1) ?? 0;
      const needed = widths[level] ?? 0;
      path.push(nextLevel({ available: 460, needed, level, last: 1, known }));
    }
    // One look at the step before, then it stays.
    expect(path).toEqual([1, 0, 1, 1, 1, 1, 1]);
  });
});
