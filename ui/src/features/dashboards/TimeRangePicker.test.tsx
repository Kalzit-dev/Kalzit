import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useRangeSteps } from "./TimeRangePicker";
import type { TextRange } from "./timeRange";

/** The steps of a page that shows a new range only when the test hands it back. */
function steps() {
  const asked: TextRange[] = [];
  const view = renderHook(
    ({ value }: { value: TextRange }) => useRangeSteps(value, (range) => asked.push(range)),
    { initialProps: { value: { from: "now-6h", to: "now" } } },
  );
  return { asked, view, back: () => act(() => view.result.current.back()) };
}

describe("the steps of the time range", () => {
  it("counts every press, also before the page shows the range of the one before", () => {
    const { asked, view, back } = steps();
    back();
    back();
    expect(asked).toEqual([
      { from: "now-12h", to: "now-6h" },
      { from: "now-18h", to: "now-12h" },
    ]);
    // The first one shows while the second is on its way: a third goes on from the second.
    view.rerender({ value: { from: "now-12h", to: "now-6h" } });
    back();
    expect(asked.at(-1)).toEqual({ from: "now-24h", to: "now-18h" });
  });

  it("starts from a range chosen meanwhile", () => {
    const { asked, view, back } = steps();
    back();
    view.rerender({ value: { from: "now-1h", to: "now" } });
    back();
    expect(asked.at(-1)).toEqual({ from: "now-2h", to: "now-1h" });
  });
});
