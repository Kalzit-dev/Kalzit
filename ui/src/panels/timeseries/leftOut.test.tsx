import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { Frame } from "../../api/generated/shapes";
import { parseFieldConfig } from "../fieldConfig/fieldConfig";

/** How often the chart's data was worked out. */
const worked = vi.hoisted(() => ({ out: 0 }));
vi.mock("./align", async (original) => {
  const real = await original<typeof import("./align")>();
  return {
    ...real,
    chartData: (...args: Parameters<typeof real.chartData>) => {
      worked.out += 1;
      return real.chartData(...args);
    },
  };
});

const { timeseriesPanel } = await import(".");

const frames: Frame[] = [
  {
    fields: [
      { name: "time", type: "time", values: [0, 60_000, 120_000, 180_000] },
      { name: "sales", type: "number", values: [0, -2, 3, 10] },
    ],
  },
];
const options = timeseriesPanel.options({});
const range = { from: 0, to: 180_000 };
const linear = parseFieldConfig({ defaults: {}, overrides: [] });
const log = parseFieldConfig({ defaults: { axisScale: "log" }, overrides: [] });
const { Panel } = timeseriesPanel;
const panel = (fieldConfig: typeof linear) => (
  <Panel
    frames={frames}
    options={options}
    fieldConfig={fieldConfig}
    timeRange={range}
    title="Sales"
  />
);

describe("the points a log axis leaves out", () => {
  it("works the data out once, for the chart alone, on a linear axis", () => {
    worked.out = 0;
    render(panel(linear));
    expect(worked.out).toBe(1);
    expect(screen.queryByText(/points? .*(log|≤ 0)/i)).toBeNull();
  });

  it("counts them when the axis changes from linear to log and back", () => {
    const view = render(panel(linear));
    expect(document.querySelector(".ts__note")).toBeNull();
    view.rerender(panel(log));
    expect(document.querySelector(".ts__note")?.textContent).toMatch(/\b2\b/);
    view.rerender(panel(linear));
    expect(document.querySelector(".ts__note")).toBeNull();
  });
});
