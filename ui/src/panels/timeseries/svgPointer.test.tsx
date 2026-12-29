import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_LEGEND } from "../fieldConfig/legendOptions";

/** How often a series' line was worked out. */
const lines = vi.hoisted(() => ({ drawn: 0 }));
vi.mock("./series", async (original) => {
  const real = await original<typeof import("./series")>();
  return {
    ...real,
    linePath: (...args: Parameters<typeof real.linePath>) => {
      lines.drawn += 1;
      return real.linePath(...args);
    },
  };
});

const { SvgTimeSeriesChart } = await import("./SvgTimeSeriesChart");
const { resolveStyles } = await import("./styles");

/** The Trend panel always draws this way, with up to 100,000 rows. */
describe("the SVG chart under the pointer", () => {
  it("draws the cursor without working its lines out again", () => {
    const series = [
      { name: "a", times: Float64Array.of(0, 50, 100), values: Float64Array.of(1, 3, 2) },
      { name: "b", times: Float64Array.of(0, 50, 100), values: Float64Array.of(5, 4, 6) },
    ];
    render(
      <SvgTimeSeriesChart
        series={series}
        styles={resolveStyles(series)}
        timeRange={{ from: 0, to: 100 }}
        title="Revenue"
        legend={DEFAULT_LEGEND}
        tooltip="all"
        format={(_index, value) => String(value)}
        axisFormat={String}
      />,
    );
    const before = lines.drawn;
    expect(before).toBeGreaterThan(0);
    // jsdom has no layout: the plot is 10 px wide, right of the 56 px value axis.
    fireEvent.pointerMove(screen.getByRole("group", { name: "Revenue" }), {
      clientX: 60,
      clientY: 10,
    });
    expect(document.querySelector(".ts__cursor")).not.toBeNull();
    expect(lines.drawn).toBe(before);
  });
});
