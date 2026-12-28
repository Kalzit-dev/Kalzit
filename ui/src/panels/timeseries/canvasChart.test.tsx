import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_LEGEND } from "../fieldConfig/legendOptions";
import type { TimeSeriesChartProps } from "./ChartShell";
import { canvasChart, STAND_IN_AFTER_MS, STAND_IN_VALUES } from "./canvasChart";
import type { Series } from "./series";
import { resolveStyles } from "./styles";

/** One series of `count` values, a second apart. */
function line(count: number): Series[] {
  const times = Float64Array.from({ length: count }, (_, i) => i * 1000);
  return [{ name: "sales", times, values: times.map((_, i) => i % 7) }];
}

const SMALL = line(10);
const LARGE = line(STAND_IN_VALUES + 1);

const props = (series: Series[]): TimeSeriesChartProps => ({
  series,
  styles: resolveStyles(series),
  timeRange: { from: 0, to: 60_000 },
  title: "Revenue",
  legend: DEFAULT_LEGEND,
  tooltip: "all",
  format: (_index, value) => String(value),
  axisFormat: String,
  note: "2 points left out",
});

const Canvas = () => <p>Canvas chart</p>;

/** A load of the canvas chart's code the test answers itself, attempt by attempt. */
function pendingLoad() {
  const attempts: { arrive: () => void; fail: () => void }[] = [];
  const load = () =>
    new Promise<typeof Canvas>((resolve, reject) => {
      attempts.push({
        arrive: () => resolve(Canvas),
        fail: () => reject(new TypeError("Failed to fetch dynamically imported module: x")),
      });
    });
  return { attempts, load };
}

const standIn = () => document.querySelector("svg.ts__svg");
const plot = () => screen.getByRole("group", { name: "Revenue" });

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("the canvas chart while its code loads", () => {
  it("lets the SVG chart stand in for a small result", async () => {
    const { attempts, load } = pendingLoad();
    const Chart = canvasChart(load);
    render(<Chart {...props(SMALL)} />);
    expect(standIn()).not.toBeNull();
    await act(async () => attempts[0]?.arrive());
    expect(screen.getByText("Canvas chart")).toBeTruthy();
    expect(standIn()).toBeNull();
  });

  it("never draws a large result as SVG when the code arrives", async () => {
    const { attempts, load } = pendingLoad();
    const Chart = canvasChart(load);
    render(<Chart {...props(LARGE)} />);
    expect(standIn()).toBeNull();
    // Title, legend and note stand already, and the empty plot says that it is on its way.
    expect(plot().getAttribute("aria-busy")).toBe("true");
    expect(screen.getByRole("status").textContent).toBe("Loading…");
    expect(screen.getByText("sales")).toBeTruthy();
    expect(screen.getByText("2 points left out")).toBeTruthy();
    await act(async () => attempts[0]?.arrive());
    expect(screen.getByText("Canvas chart")).toBeTruthy();
    expect(attempts).toHaveLength(1);
  });

  it("draws at once after a preload", async () => {
    const { attempts, load } = pendingLoad();
    const Chart = canvasChart(load);
    Chart.preload();
    await act(async () => attempts[0]?.arrive());
    render(<Chart {...props(LARGE)} />);
    expect(screen.getByText("Canvas chart")).toBeTruthy();
    expect(attempts).toHaveLength(1);
  });

  it("draws a large result as SVG when the code cannot be loaded, and tries again", async () => {
    const { attempts, load } = pendingLoad();
    const Chart = canvasChart(load);
    const view = render(<Chart {...props(LARGE)} />);
    await act(async () => attempts[0]?.fail());
    expect(standIn()).not.toBeNull();
    expect(plot().hasAttribute("aria-busy")).toBe(false);
    // The next result asks again; the chart stays on screen meanwhile.
    view.rerender(<Chart {...props(line(STAND_IN_VALUES + 2))} />);
    expect(attempts).toHaveLength(2);
    expect(standIn()).not.toBeNull();
    await act(async () => attempts[1]?.arrive());
    expect(screen.getByText("Canvas chart")).toBeTruthy();
  });

  it("draws a large result as SVG when the code takes too long, until it arrives", async () => {
    const { attempts, load } = pendingLoad();
    const Chart = canvasChart(load);
    render(<Chart {...props(LARGE)} />);
    act(() => void vi.advanceTimersByTime(STAND_IN_AFTER_MS - 1));
    expect(standIn()).toBeNull();
    act(() => void vi.advanceTimersByTime(1));
    expect(standIn()).not.toBeNull();
    await act(async () => attempts[0]?.arrive());
    expect(screen.getByText("Canvas chart")).toBeTruthy();
  });

  it("does not wait longer because new results keep coming", () => {
    const { load } = pendingLoad();
    const Chart = canvasChart(load);
    const view = render(<Chart {...props(LARGE)} />);
    act(() => void vi.advanceTimersByTime(STAND_IN_AFTER_MS - 1));
    view.rerender(<Chart {...props(line(STAND_IN_VALUES + 2))} />);
    expect(standIn()).toBeNull();
    act(() => void vi.advanceTimersByTime(1));
    expect(standIn()).not.toBeNull();
  });
});
