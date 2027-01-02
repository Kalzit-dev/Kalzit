import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Frame } from "../api/generated/shapes";
import { valueAxis } from "./axis";
import { LINEAR, valueScale } from "./axisScale";
import { barData } from "./bar";
import { bucketIndex } from "./buckets";
import { EMPTY_FIELD_CONFIG } from "./fieldConfig/fieldConfig";
import { formatValue } from "./frame";
import { heatmapData } from "./heatmap";
import { histogram } from "./histogram";
import { pieSlices } from "./piechart";
import { reduceFrames } from "./reduce";
import { getPanel } from "./registry";
import { footerText, parseFilter, shownTexts } from "./table";
import { buildSeries, nearestIndex, niceTicks } from "./timeseries/series";
import type { AnyPanelPlugin } from "./types";

/** Text measured at 7 px a character, or at 18 px where the font is the gauge's large value. */
vi.mock("./measure", async (original) => ({
  ...(await original<typeof import("./measure")>()),
  tabularWidth: (text: string) => text.length * 18,
}));

/** How often a table or a filter has written a value as text. */
const written = vi.hoisted(() => ({ times: 0 }));
vi.mock("./frame", async (original) => {
  const frames = await original<typeof import("./frame")>();
  return {
    ...frames,
    formatValue: (...args: Parameters<typeof frames.formatValue>) => {
      written.times++;
      return frames.formatValue(...args);
    },
  };
});

const WIDTH = 640;
const RANGE = { from: 0, to: 100_000 };
afterEach(cleanup);

const frame = (...fields: [name: string, type: string, values: unknown[]][]): Frame =>
  ({ fields: fields.map(([name, type, values]) => ({ name, type, values })) }) as unknown as Frame;

function draw(type: string, frames: Frame[], options: unknown = {}, timeRange = RANGE) {
  const plugin = getPanel(type) as AnyPanelPlugin;
  const { Panel } = plugin;
  return render(
    <Panel
      frames={frames}
      options={plugin.options(options)}
      fieldConfig={EMPTY_FIELD_CONFIG}
      timeRange={timeRange}
      title="Panel"
      variables={{}}
    />,
  ).container;
}

/** The names of an axis with their left and right end, at 7 px a character. */
const names = (container: HTMLElement, anchor: string) =>
  [...container.querySelectorAll(`text.ts__label[text-anchor="${anchor}"]`)].map((label) => {
    const text = label.textContent ?? "";
    const x = Number(label.getAttribute("x"));
    const wide = text.length * 7;
    const left = anchor === "middle" ? x - wide / 2 : x - wide;
    return { text, left, right: left + wide };
  });

describe("time series over rows in falling time order", () => {
  const rising = frame(
    ["time", "time", [10, 20, 30, null, 40]],
    ["a", "number", [1, 2, null, 9, 4]],
  );
  const falling = frame(
    ["time", "time", [40, null, 30, 20, 10]],
    ["a", "number", [4, 9, null, 2, 1]],
  );

  it("are read like the rising ones, without the row that has no time", () => {
    for (const rows of [rising, falling]) {
      const [line] = buildSeries([rows]);
      const at = (time: number) => line?.values[nearestIndex(line.times, time)];
      expect([...(line?.times ?? [])]).toEqual([10, 20, 30, 40]);
      expect([...(line?.values ?? [])]).toEqual([1, 2, Number.NaN, 4]);
      expect([at(11), at(19), at(40), at(45)]).toEqual([1, 2, 4, 4]);
      expect(line?.values.at(-1)).toBe(4);
    }
    // The fields of a frame share their times.
    const two = buildSeries([{ fields: [...rising.fields, ...rising.fields.slice(1)] }]);
    expect(two[0]?.times).toBe(two[1]?.times);
  });
});

describe("the last value of a field", () => {
  const last = (...fields: Parameters<typeof frame>) =>
    reduceFrames([frame(...fields)], EMPTY_FIELD_CONFIG, "last", "en").map((i) => i.display.text);

  it("is the one with the latest time, whichever row comes first", () => {
    expect(last(["time", "time", [30, 20, 10]], ["v", "number", [69, 40, 10]])).toEqual(["69"]);
    expect(last(["v", "int64", ["69", "10"]], ["day", "date", [864e5, 0]])).toEqual(["69"]);
    // Rows without a value or a time do not count; of two at one time the later row does.
    expect(
      last(["time", "time", [40, 30, 30, 10, null]], ["v", "number", [null, 1, 2, 3, 4]]),
    ).toEqual(["2"]);
  });

  it("goes by the time field where there is a date as well", () => {
    const day = ["day", "date", [0, 864e5]] as [string, string, unknown[]];
    const time = ["time", "time", [30, 20]] as [string, string, unknown[]];
    expect(last(day, time, ["v", "number", [69, 10]])).toEqual(["69"]);
    const [line] = buildSeries([frame(day, time, ["v", "number", [69, 10]])]);
    expect([...(line?.times ?? [])]).toEqual([20, 30]);
  });

  it("names the bars by the time field too", () => {
    const rows = (...fields: Parameters<typeof frame>) =>
      barData([frame(...fields, ["v", "number", [69, 10]])], "en", EMPTY_FIELD_CONFIG, "UTC")
        ?.categories;
    const time = ["time", "time", [72e5, 36e5]] as [string, string, unknown[]];
    const both = rows(["day", "date", [0, 864e5]], time);
    expect(both).toHaveLength(2);
    expect(both).toEqual(rows(time));
  });

  it("is the last row's where there is no time", () => {
    expect(last(["v", "number", [69, 40, 10]])).toEqual(["10"]);
    expect(last(["time", "time", [null, null]], ["v", "number", [1, 2]])).toEqual(["2"]);
  });

  it("is shown by stat, gauge, bar gauge and pie, and the stat's trend runs to it", () => {
    const rising = frame(["time", "time", [10, 20, 30]], ["v", "number", [10, 40, 69]]);
    const falling = frame(["time", "time", [30, 20, 10]], ["v", "number", [69, 40, 10]]);
    for (const type of ["stat", "gauge", "bargauge"]) {
      const text = (rows: Frame) => {
        const container = draw(type, [rows], { reducer: "last" });
        const found = { text: container.textContent, line: lines(container) };
        cleanup();
        return found;
      };
      const down = text(falling);
      expect(down.text, type).toContain("69");
      expect(down, type).toEqual(text(rising));
      if (type === "stat") expect(down.line).toHaveLength(1);
    }
    expect(pieSlices([falling], EMPTY_FIELD_CONFIG, "last", "en").map((s) => s.value)).toEqual([
      69,
    ]);
  });
  const lines = (container: HTMLElement) =>
    [...container.querySelectorAll(".stat__spark")].map((path) => path.getAttribute("d"));
});

describe("values that lie very close together", () => {
  it("are one value to an axis, and its ticks always end", () => {
    for (const [low, high] of [
      [0.3, 0.1 + 0.2],
      [1.7e18, 1.7e18 + 256],
      [-1.7e18 - 256, -1.7e18],
    ] as const) {
      expect(niceTicks(low, high, 5)).toEqual([low]);
      const scale = valueScale({ min: low, max: high }, LINEAR, 5);
      expect(scale.ticks.length).toBeGreaterThan(1);
      expect(scale.ticks.length).toBeLessThan(20);
      expect(new Set(scale.ticks).size).toBe(scale.ticks.length);
      expect(scale.min).toBeLessThan(low);
      expect(scale.max).toBeGreaterThan(high);
      expect(valueAxis(low, high, 5).ticks).toEqual([low]);
    }
  });

  it("keep their own ticks as long as numbers can tell them apart", () => {
    expect(niceTicks(1_700_000_000_000, 1_700_000_000_010, 5)).toEqual([
      1_700_000_000_000, 1_700_000_000_002, 1_700_000_000_004, 1_700_000_000_006, 1_700_000_000_008,
      1_700_000_000_010,
    ]);
    expect(niceTicks(0, 0.5, 5)).toEqual([0, 0.1, 0.2, 0.3, 0.4, 0.5]);
    expect(valueAxis(1_000_000, 1_000_000.5, 5)).toEqual({
      ticks: [1_000_000, 1_000_000.1, 1_000_000.2, 1_000_000.3, 1_000_000.4, 1_000_000.5],
      min: 1_000_000,
      max: 1_000_000.5,
    });
  });
});

describe("very small numbers", () => {
  const text = (value: number, language = "en") => formatValue("number", value, language);

  it("are shown as what they are, never as 0", () => {
    expect(text(0.0000001)).toBe("0.0000001");
    expect(text(-0.0000006)).toBe("-0.0000006");
    expect(text(0.0000001, "de")).toBe("0,0000001");
    expect(text(1.5e-12)).toBe("1.5E-12");
    expect(text(0)).toBe("0");
    expect(text(0.25)).toBe("0.25");
    expect(text(0.123456789)).toBe("0.123457");
  });

  it("keep at least three digits", () => {
    expect(text(0.0000015)).toBe("0.0000015");
    expect(text(-0.00001234)).toBe("-0.00001234");
    expect(text(0.000123456)).toBe("0.000123");
  });

  it("stay in the footer of a table", () => {
    const column = {
      field: { name: "v", type: "number", values: [] } as never,
      options: {},
      range: undefined,
    };
    const footer = (value: number, options = {}) =>
      footerText(
        (key) => key,
        "variance",
        { kind: "number", value } as never,
        { ...column, options },
        2,
        "en",
        null,
      );
    expect(footer(0.0000001)).toBe("0.0000001");
    expect(footer(1.23456)).toBe("1.23");
    expect(footer(0)).toBe("0");
    expect(footer(0.0000001, { decimals: 1 })).toBe("0");
  });

  it("stay in the hint of a trend", () => {
    const rows = frame(["x", "number", [0.0000002, 0.0000001]], ["v", "number", [1, 2]]);
    const container = draw("trend", [rows], { xField: "x" });
    expect(container.textContent).toContain("falls back to 0.0000001");
  });

  it("stay in the heatmap's scale", () => {
    const container = draw(
      "heatmap",
      [frame(["time", "time", [0, 50_000]], ["b", "number", [0.001, 0.002]])],
      { mode: "buckets" },
    );
    expect(container.querySelector(".heatmap__scale")?.textContent).toContain("0.002");
  });
});

describe("buckets", () => {
  const tenths = [0.1, 0.2, 0.3, 0.3, 0.4, 0.5, 0.6, 0.6, 0.6, 0.7];
  const options = getPanel("histogram")?.options({ bucketSize: 0.1 }) as Parameters<
    typeof histogram
  >[1];
  const counts = (values: number[]) =>
    histogram([frame(["v", "number", values])], options, EMPTY_FIELD_CONFIG)?.series[0]?.counts;

  it("hold the values that start them, also at a decimal size", () => {
    expect(counts(tenths)).toEqual([1, 1, 2, 1, 1, 3, 1]);
    expect(counts(tenths.map((v) => -v))).toEqual([1, 3, 1, 1, 2, 1, 1]);
    expect(counts([0.3, 0.35, 0.4])).toEqual([2, 1]);
  });

  it("do not take a value that lies below their start", () => {
    expect(bucketIndex(2.999, 0, 1)).toBe(2);
    expect(bucketIndex(-0.1, 0, 1)).toBe(-1);
    expect(bucketIndex(7, 0, 2)).toBe(3);
  });

  it("count the same way in the heatmap", () => {
    const heat = getPanel("heatmap")?.options({ xBuckets: 2, yBuckets: 10 }) as Parameters<
      typeof heatmapData
    >[1];
    const data = heatmapData(
      [frame(["time", "time", tenths.map(() => 0)], ["v", "number", tenths])],
      heat,
      RANGE,
      { ...EMPTY_FIELD_CONFIG, defaults: { ...EMPTY_FIELD_CONFIG.defaults, min: 0, max: 1 } },
      "en",
    );
    expect([...(data?.cells ?? [])].slice(0, 10)).toEqual([0, 1, 1, 2, 1, 1, 3, 1, 0, 0]);
  });

  it("count values that are all one large number", () => {
    const found = histogram(
      [frame(["v", "number", [1.7e18, 1.7e18]])],
      getPanel("histogram")?.options({}) as typeof options,
      EMPTY_FIELD_CONFIG,
    );
    expect(found?.series[0]?.counts.reduce((a, b) => a + b, 0)).toBe(2);
  });
});

describe("the histogram's axes", () => {
  it("have a line at whole counts only, each with its own name", () => {
    for (const values of [
      [5, 9],
      [0, ...Array.from({ length: 10 }, () => 4)],
      [1, 1, 1, 5],
    ]) {
      const ticks = names(draw("histogram", [frame(["v", "number", values])]), "end").map((n) =>
        Number(n.text),
      );
      expect(ticks.length).toBeGreaterThan(1);
      expect(new Set(ticks).size).toBe(ticks.length);
      const steps = ticks.slice(1).map((tick, i) => tick - (ticks[i] as number));
      expect(new Set(steps).size, ticks.join(", ")).toBe(1);
      cleanup();
    }
  });

  it("name the bucket borders whole and apart", () => {
    const values = Array.from({ length: 60 }, (_, i) => (10 + i) * 100_000);
    const found = names(draw("histogram", [frame(["v", "number", values])]), "middle");
    expect(found.length).toBeGreaterThan(3);
    found.forEach((name, i) => {
      expect(name.left, name.text).toBeGreaterThanOrEqual(0);
      expect(name.right, name.text).toBeLessThanOrEqual(WIDTH);
      const next = found[i + 1];
      if (next !== undefined) expect(next.left, name.text).toBeGreaterThan(name.right);
    });
  });
});

describe("names and values that need more room", () => {
  it("leave out the last time of a status history where it would be cut", () => {
    const hour = 3_600_000;
    const times = [0, 1, 2, 3, 4].map((n) => n * hour);
    // The last full hour lies at 98 % of the width.
    const container = draw(
      "status-history",
      [frame(["time", "time", times], ["state", "string", times.map(() => "ok")])],
      {},
      { from: 0, to: 4 * hour + 300_000 },
    );
    const at = [...container.querySelectorAll(".state__axis-svg text")].map((label) =>
      Number.parseFloat(label.getAttribute("x") ?? ""),
    );
    expect(at.length).toBeGreaterThan(1);
    expect(Math.max(...at)).toBeLessThanOrEqual(95);
  });

  it("give the heatmap's row names the room they need", () => {
    const container = draw("heatmap", [
      frame(["time", "time", [0, 50_000]], ["b", "number", [-200_000, -141_000]]),
    ]);
    const rows = names(container, "end");
    expect(rows[0]?.text).toBe("-200,000 – -194,100");
    for (const row of rows) expect(row.left, row.text).toBeGreaterThanOrEqual(0);
  });

  it("shorten a row name of the heatmap that would take more than its share", () => {
    const container = draw("heatmap", [
      frame(["time", "time", [0, 50_000]], ["b", "number", [-200e9, -141e9]]),
    ]);
    const rows = names(container, "end");
    // The whole name, "-200,000,000,000 – -194,100,000,000", is 245 px wide.
    expect(rows[0]?.text).toMatch(/^-200,000,000,000 .*…$/);
    for (const row of rows) {
      expect(row.left, row.text).toBeGreaterThanOrEqual(0);
      expect(row.right, row.text).toBeLessThanOrEqual(WIDTH * 0.3);
    }
  });

  it("make a gauge's long number smaller, and leave a short one alone", () => {
    const values = (value: number) =>
      draw("gauge", [frame(["v", "number", [value]])]).querySelector("text.gauge__text");
    const long = values(21_474_836_480);
    expect(long?.textContent).toBe("21,474,836,480");
    const scale = Number(/scale\(([\d.]+)\)/.exec(long?.getAttribute("transform") ?? "")?.[1]);
    expect(scale * 14 * 18).toBeLessThanOrEqual(124.5);
    expect(scale).toBeGreaterThan(0.4);
    cleanup();
    expect(values(42)?.getAttribute("transform")).toBeNull();
  });
});

describe("XY chart", () => {
  const plotted = (container: HTMLElement) => {
    const svg = container.querySelector(".xy__svg");
    const [width, height] = ["width", "height"].map((k) => Number(svg?.getAttribute(k)));
    return [...container.querySelectorAll(".xy__point")].map((point) => {
      const [x, y, r] = ["cx", "cy", "r"].map((k) => Number(point.getAttribute(k)));
      return {
        whole:
          point.closest("[clip-path]") === null &&
          (x as number) - (r as number) >= 0 &&
          (y as number) - (r as number) >= 0 &&
          (x as number) + (r as number) <= (width as number) &&
          (y as number) + (r as number) <= (height as number),
        x: (x as number) / (width as number),
        y: (y as number) / (height as number),
      };
    });
  };

  it("draws the points at its edges whole, the largest too", () => {
    const rows = frame(["a", "number", [0, 5, 10]], ["b", "number", [0, 5, 10]]);
    expect(plotted(draw("xy", [rows])).map((p) => p.whole)).toEqual([true, true, true]);
    cleanup();
    const withSize = { fields: [...rows.fields, ...frame(["n", "number", [1, 2, 3]]).fields] };
    const sized = draw("xy", [withSize], { sizeBy: "n", sizeMin: 4, sizeMax: 40 });
    expect(plotted(sized).map((p) => p.whole)).toEqual([true, true, true]);
  });

  it("draws both of two points that lie too close for an axis to tell apart", () => {
    for (const [low, high] of [
      [1.7e18, 1.7e18 + 25_600],
      [0.3, 0.3 + 1e-14],
      [0.3, 0.1 + 0.2],
    ]) {
      for (const [a, b] of [
        [
          [low, high],
          [1, 2],
        ],
        [
          [1, 2],
          [low, high],
        ],
      ]) {
        const rows = frame(["a", "number", a as number[]], ["b", "number", b as number[]]);
        const points = plotted(draw("xy", [rows]));
        expect(
          points.map((p) => p.whole),
          `${low} and ${high}`,
        ).toEqual([true, true]);
        cleanup();
      }
    }
    expect(valueAxis(0.3, 0.3 + 1e-14, 5).max).toBe(0.3 + 1e-14);
  });

  it("puts the one point of a single row into the middle", () => {
    const [point] = plotted(draw("xy", [frame(["a", "number", [10]], ["b", "number", [200]])]));
    expect(point?.whole).toBe(true);
    expect(point?.x).toBeGreaterThan(0.3);
    expect(point?.x).toBeLessThan(0.75);
    expect(point?.y).toBeGreaterThan(0.25);
    expect(point?.y).toBeLessThan(0.75);
  });
});

describe("a trend's points without a neighbour", () => {
  const trend = (values: unknown[]) =>
    frame(["n", "number", values.map((_, i) => i + 1)], ["v", "number", values]);
  const points = (container: HTMLElement) => [
    ...container.querySelectorAll(".ts__svg .ts__points circle"),
  ];

  it("are drawn: the one of a single row, and one between two gaps", () => {
    const [only, ...more] = points(draw("trend", [trend([7])]));
    expect(more).toEqual([]);
    expect(Number(only?.getAttribute("cx")) / WIDTH).toBeGreaterThan(0.3);
    expect(Number(only?.getAttribute("cx")) / WIDTH).toBeLessThan(0.75);
    cleanup();
    expect(points(draw("trend", [trend([1, null, 3, null, 5, 6])]))).toHaveLength(2);
    cleanup();
    expect(points(draw("trend", [trend([1, 2, 3])]))).toEqual([]);
  });
});

describe("pie chart without a slice", () => {
  it("says that no slice is above zero where there are numbers", () => {
    const none = "A pie shows values above zero only, and no slice has one.";
    const label: [string, string, unknown[]] = ["name", "string", ["a", "b"]];
    draw("piechart", [frame(label, ["v", "number", [-5, 0]])]);
    expect(screen.getByText(none)).toBeTruthy();
    cleanup();
    // The result has a number above zero, its sum is below.
    draw("piechart", [frame(["v", "number", [5, -10]])], { reducer: "sum" });
    expect(screen.getByText(none)).toBeTruthy();
    cleanup();
    draw("piechart", [frame(label, ["v", "number", [null, null]])]);
    expect(screen.getByText("No number fields in the result.")).toBeTruthy();
  });
});

describe("a table's column filter", () => {
  const number = { name: "v", type: "number", values: [] } as never;
  const text = { name: "v", type: "time", values: [] } as never;

  it("finds the text the cell shows, whatever space it has", () => {
    const shown = shownTexts((raw) => formatValue("number", raw, "de"));
    expect(parseFilter("1.234,5", number, {}, "de", shown)?.(1234.5)).toBe(true);
    expect(parseFilter("1234.5", number, {}, "de", shown)?.(1234.5)).toBe(true);
    expect(parseFilter("1.235", number, {}, "de", shown)?.(1234.5)).toBe(false);
    const time = shownTexts(() => "3/1/26, 10:00:00\u202fAM");
    expect(parseFilter("3/1/26, 10:00:00 am", text, {}, "en", time)?.(1)).toBe(true);
    expect(
      parseFilter(
        "–",
        number,
        {},
        "en",
        shownTexts(() => "–"),
      )?.(null),
    ).toBe(true);
    expect(
      parseFilter(
        "5",
        number,
        {},
        "en",
        shownTexts(() => ""),
      )?.(null),
    ).toBe(false);
  });

  it("writes each cell once, however much is typed", () => {
    const rows = 3000;
    const values = Array.from({ length: rows }, (_, i) => i * 60_000);
    const container = draw("table", [frame(["at", "time", values])], { columnFilters: true });
    const field = container.querySelector("thead input") as HTMLInputElement;
    const type = (value: string) => {
      const before = written.times;
      fireEvent.change(field, { target: { value } });
      return written.times - before;
    };
    // No raw value holds the text, so the first one asks for what every cell shows; after it only
    // the rows in view are written.
    expect(type("1/")).toBeGreaterThanOrEqual(rows);
    for (const text of ["1/2", "1/2/", "1/2"]) {
      expect(type(text), text).toBeLessThan(rows / 10);
    }
    expect(container.querySelectorAll("tbody td.vt__cell").length).toBeGreaterThan(0);
  });

  it("compares with a number as the person writes it, or a plain one", () => {
    const over = (typed: string, language: string, value: number) =>
      parseFilter(typed, number, {}, language)?.(value);
    expect(over(">1.234,5", "de", 1235)).toBe(true);
    expect(over(">1.234", "de", 1000)).toBe(false);
    expect(over(">2.5", "de", 3)).toBe(true);
    expect(over(">2.5", "de", 2)).toBe(false);
    expect(over("=1,234.5", "en", 1234.5)).toBe(true);
    expect(over("<=-1,000", "en", -1000)).toBe(true);
    expect(over(">1e3", "en", 1001)).toBe(true);
  });
});
