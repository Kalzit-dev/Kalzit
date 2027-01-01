import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { Frame } from "../../api/generated/shapes";
import { EMPTY_FIELD_CONFIG } from "../fieldConfig/fieldConfig";
import { rowCount } from "../frame";
import { getPanel } from "../registry";
import { ENTRIES } from "./entries";
import { factsOf } from "./facts";
import { unfitReason } from "./needs";
import {
  extremeRows,
  MAX_SAMPLE_CATEGORIES,
  MAX_SAMPLE_NODES,
  MAX_SAMPLE_POINTS,
  sampleOf,
} from "./sample";
import { CATEGORIES, frames, RESULTS, START, timed } from "./test/results";

const context = {
  range: { from: START, to: START + 90 * 86_400_000 },
  config: EMPTY_FIELD_CONFIG,
  dateLocale: "en-US",
  timeZone: "UTC",
};

describe("the sample the pictures share", () => {
  it("keeps the ends, the smallest and the largest value of a long series", () => {
    const frame = timed(100_000, 4, 1000);
    const spike = frame.fields[2];
    if (spike === undefined) throw new Error("no field");
    spike.values[54_321] = 9000;
    spike.values[12_345] = -9000;
    const [points] = sampleOf(frames(frame), context).points;
    const kept = points?.fields[2]?.values ?? [];
    expect(kept.length).toBeLessThanOrEqual(MAX_SAMPLE_POINTS);
    expect(kept).toContain(9000);
    expect(kept).toContain(-9000);
    expect(points?.fields[0]?.values[0]).toBe(START);
    expect(points?.fields[0]?.values.at(-1)).toBe(START + 99_999_000);
  });

  it("takes every row of a short table", () => {
    expect(extremeRows(5, CATEGORIES.fields.slice(1))).toEqual([0, 1, 2, 3, 4]);
  });

  it("keeps the largest categories in their order", () => {
    const names = Array.from({ length: 50 }, (_, i) => `c${i}`);
    const table: Frame = {
      fields: [
        { name: "name", type: "string", values: names },
        { name: "n", type: "number", values: names.map((_, i) => (i % 2 === 0 ? i : 0)) },
      ],
    };
    const [bars] = sampleOf(frames(table), context).bars;
    expect(bars?.fields[1]?.values).toEqual([34, 36, 38, 40, 42, 44, 46, 48]);
    expect(rowCount(bars ?? table)).toBe(MAX_SAMPLE_CATEGORIES);
  });

  it("reduces every row, so a number shown is the panel's", () => {
    const sample = sampleOf(frames(timed(5000)), context);
    const [item] = sample.reduced("max");
    expect(item?.display.numeric).toBeCloseTo(90, 1);
  });

  it("keeps the nodes with the most edges, and the edges between them", () => {
    const { graph } = sampleOf(RESULTS.graph, context);
    expect(graph?.nodes).toHaveLength(MAX_SAMPLE_NODES);
    const ids = new Set(graph?.nodes.map((node) => node.id));
    expect(graph?.edges.every((edge) => ids.has(edge.from) && ids.has(edge.to))).toBe(true);
  });
});

describe("the pictures", () => {
  const cases = (Object.keys(RESULTS) as (keyof typeof RESULTS)[])
    .filter((name) => name !== "empty")
    .flatMap((name) =>
      ENTRIES.filter(
        (entry) =>
          entry.type !== "text" && unfitReason(entry.needs, factsOf(RESULTS[name], [])) === null,
      ).map((entry) => [name, entry.type, entry] as const),
    );

  it.each(cases)("%s as %s has only finite coordinates", async (name, type, entry) => {
    const sample = sampleOf(RESULTS[name], context);
    const mini = entry.mini ?? (await entry.loadMini?.());
    const picture = mini?.({
      sample,
      options: getPanel(type)?.options({}),
      config: EMPTY_FIELD_CONFIG,
    });
    const { container } = render(<svg aria-hidden="true">{picture}</svg>);
    expect(container.innerHTML).not.toMatch(/NaN|Infinity|undefined/);
    // Places read from a code or a name need the panel's country list; the drawing stands in.
    if (type !== "map" || name === "places" || name === "cities") {
      expect(container.querySelectorAll("path, rect, circle, text").length).toBeGreaterThan(0);
    }
  });
});

describe("a picture agrees with its panel", () => {
  const draw = (type: string, result: (typeof RESULTS)[keyof typeof RESULTS], options = {}) => {
    const entry = ENTRIES.find((one) => one.type === type);
    const picture = entry?.mini?.({
      sample: sampleOf(result, context),
      options: getPanel(type)?.options(options),
      config: EMPTY_FIELD_CONFIG,
    });
    return render(<svg aria-hidden="true">{picture}</svg>).container;
  };

  it("draws a line per series and a bar per category", () => {
    expect(draw("timeseries", RESULTS.time).querySelectorAll(".mini__line")).toHaveLength(3);
    expect(draw("bar", RESULTS.categories).querySelectorAll(".mini__fill")).toHaveLength(3);
    expect(draw("piechart", RESULTS.categories).querySelectorAll(".mini__part")).toHaveLength(3);
  });

  it("stacks bars where the options do", () => {
    const width = (container: Element) =>
      Number(container.querySelector(".mini__fill")?.getAttribute("width"));
    const table = frames({
      fields: [
        ...CATEGORIES.fields,
        { name: "cost", type: "number", values: [3, 2, 1] },
        { name: "tax", type: "number", values: [3, 2, 1] },
      ],
    });
    expect(width(draw("bar", table, { stacking: "normal" }))).toBeGreaterThan(
      2 * width(draw("bar", table)),
    );
  });

  it("shows the value of a single number", () => {
    expect(draw("stat", RESULTS.one).textContent).toBe("42");
  });
});
