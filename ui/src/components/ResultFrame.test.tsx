import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ResultFrame, type ResultState } from "./ResultFrame";

const VIEWS = [
  { id: "series", label: "Time series" },
  { id: "table", label: "Table" },
] as const;

const figure = () => screen.getByRole("figure", { name: "Result: table, 5 rows" });

describe("ResultFrame", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("is a figure with a name, and has no head without anything for it", () => {
    const { container } = render(
      <ResultFrame label="Result: table, 5 rows" note="5 of 1,204 rows">
        <p>B2-06</p>
      </ResultFrame>,
    );
    expect(within(figure()).getByText("B2-06")).toBeTruthy();
    expect(within(figure()).getByText("5 of 1,204 rows")).toBeTruthy();
    expect(container.querySelector(".result-frame__head")).toBeNull();
    // The words around it say what it is.
    expect(screen.queryByText("Result: table, 5 rows")).toBeNull();
  });

  it("switches the view, opens it large and shows the legend", async () => {
    const user = userEvent.setup();
    const onView = vi.fn();
    const onEnlarge = vi.fn();
    render(
      <ResultFrame
        label="Result: table, 5 rows"
        legend={<span>Hall B</span>}
        views={VIEWS}
        view="series"
        onView={onView}
        onEnlarge={onEnlarge}
        height="chart"
      />,
    );
    expect(screen.getByText("Hall B")).toBeTruthy();
    const group = screen.getByRole("radiogroup", { name: "View" });
    await user.click(within(group).getByRole("radio", { name: "Table" }));
    expect(onView).toHaveBeenCalledWith("table");
    await user.click(screen.getByRole("button", { name: "View large" }));
    expect(onEnlarge).toHaveBeenCalledTimes(1);
    expect(figure().className).toBe("result-frame result-frame--inline result-frame--chart");
  });

  it("offers no choice of a single view", () => {
    render(<ResultFrame label="Result: table, 5 rows" views={[VIEWS[1]]} view="table" />);
    expect(screen.queryByRole("radiogroup")).toBeNull();
  });

  it("says why there is no result, an error at once, and shows neither head nor content then", () => {
    const frame = (state: ResultState, message?: string) => (
      <ResultFrame
        key={state}
        label="Result: table, 5 rows"
        views={VIEWS}
        view="table"
        onEnlarge={() => undefined}
        state={state}
        message={message}
      >
        <p>B2-06</p>
      </ResultFrame>
    );
    const { rerender } = render(frame("loading"));
    expect(figure().getAttribute("aria-busy")).toBe("true");
    expect(screen.queryByText("B2-06")).toBeNull();
    rerender(frame("empty"));
    expect(screen.queryByRole("button")).toBeNull();
    expect(figure().hasAttribute("aria-busy")).toBe(false);
    expect(screen.getByRole("status").textContent).toBe("No rows");
    rerender(frame("error"));
    expect(screen.getByRole("alert").textContent).toBe("The result could not be loaded.");
    rerender(frame("error", "There is no table “racks”."));
    expect(screen.getByRole("alert").textContent).toBe("There is no table “racks”.");
    rerender(frame("withheld"));
    expect(screen.getByRole("status").textContent).toBe("You can no longer see this result.");
    expect(screen.queryByRole("radiogroup")).toBeNull();
    expect(screen.queryByText("B2-06")).toBeNull();
    rerender(frame("ready"));
    expect(screen.getByText("B2-06")).toBeTruthy();
  });

  it("keeps its controls and their focus while another view or more rows load", async () => {
    const user = userEvent.setup();
    const onEnlarge = vi.fn();
    const frame = (state: ResultState) => (
      <ResultFrame
        label="Result: table, 5 rows"
        views={VIEWS}
        view="table"
        onView={() => undefined}
        onEnlarge={onEnlarge}
        note={<button type="button">More rows</button>}
        state={state}
      />
    );
    const { rerender } = render(frame("ready"));
    const chosen = screen.getByRole("radio", { name: "Table" });
    chosen.focus();
    rerender(frame("loading"));
    expect(document.activeElement).toBe(chosen);
    const enlarge = screen.getByRole("button", { name: "View large" });
    expect(enlarge.getAttribute("aria-disabled")).toBe("true");
    const reason = document.getElementById(enlarge.getAttribute("aria-describedby") ?? "");
    expect(reason?.textContent).toBe("The result is still loading.");
    await user.click(enlarge);
    expect(onEnlarge).not.toHaveBeenCalled();
    rerender(frame("ready"));
    const more = screen.getByRole("button", { name: "More rows" });
    more.focus();
    rerender(frame("loading"));
    expect(document.activeElement).toBe(more);
    // Nothing is said about a result that may not be seen.
    rerender(frame("withheld"));
    expect(screen.queryByRole("button", { name: "More rows" })).toBeNull();
  });

  it.each(["empty", "error"] as const)(
    "keeps the view choice and its focus when the result turns out %s, until it is withheld",
    (state) => {
      const frame = (now: ResultState) => (
        <ResultFrame
          label="Result: table, 5 rows"
          views={VIEWS}
          view="table"
          onEnlarge={() => undefined}
          state={now}
        />
      );
      const { rerender } = render(frame("loading"));
      const chosen = screen.getByRole("radio", { name: "Table" });
      chosen.focus();
      rerender(frame(state));
      expect(document.activeElement).toBe(chosen);
      const enlarge = screen.getByRole("button", { name: "View large" });
      expect(enlarge.getAttribute("aria-disabled")).toBe("true");
      rerender(frame("withheld"));
      expect(screen.queryByRole("radiogroup")).toBeNull();
    },
  );

  it("lets Tab reach a pane while its result is higher than it, and never a frame in the text", () => {
    let report: () => void = () => undefined;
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
    const frame = (variant: "pane" | "inline") => (
      <ResultFrame key={variant} label="Result: table, 5 rows" variant={variant}>
        <p>B2-06</p>
      </ResultFrame>
    );
    const { container, rerender } = render(frame("pane"));
    const body = container.querySelector(".result-frame__body") as HTMLElement;
    Object.defineProperty(body, "scrollHeight", { configurable: true, value: 600 });
    act(() => report());
    expect(body.tabIndex).toBe(0);
    expect(body.getAttribute("aria-label")).toBe("Result: table, 5 rows");
    rerender(frame("inline"));
    expect(container.querySelector(".result-frame__body")?.hasAttribute("tabindex")).toBe(false);
  });
});
