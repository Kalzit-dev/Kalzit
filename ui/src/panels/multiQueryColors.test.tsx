import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { Frame } from "../api/generated/shapes";
import { answerKey, barData, barSegments, endPlace, insidePlace } from "./bar";
import { displayValue, type FieldConfig, type Thresholds } from "./fieldConfig/fieldConfig";
import {
  colorLook,
  displayColor,
  FREE_CLASS,
  freeColorVars,
  seriesColor,
  valueColor,
} from "./fieldConfig/seriesColor";
import { nameFrame } from "./frame";
import { pieSlices, sliceLook } from "./piechart";
import { getPanel } from "./registry";
import type { AnyPanelPlugin } from "./types";

const NONE: FieldConfig = { defaults: {}, overrides: [] };
const FREE = "#2a9d8f";

/** One query's result: a category per row and its value, named like the panel's query. */
function query(refId: string, rows: [string, number][]): Frame {
  const frame: Frame = {
    fields: [
      { name: "region", type: "string", values: rows.map(([name]) => name) },
      { name: "value", type: "number", values: rows.map(([, value]) => value) },
    ],
  };
  nameFrame(frame, refId);
  return frame;
}

function renderPanel(
  type: string,
  frames: Frame[],
  fieldConfig: FieldConfig = NONE,
  options: Record<string, unknown> = {},
) {
  const plugin = getPanel(type) as AnyPanelPlugin;
  const { Panel } = plugin;
  return render(
    <div>
      <Panel
        frames={frames}
        options={plugin.options(options)}
        fieldConfig={fieldConfig}
        timeRange={{ from: 0, to: 100_000 }}
        title="Panel"
        variables={{}}
      />
    </div>,
  );
}

/** The free colour in effect on an element: its own `--free-color` or the nearest around it. */
function freeColorOf(element: Element): string {
  for (let at: Element | null = element; at !== null; at = at.parentElement) {
    const value = (at as HTMLElement).style?.getPropertyValue("--free-color");
    if (value !== undefined && value !== "") return value;
  }
  return "";
}

describe("a bar chart with several queries", () => {
  const a = query("A", [
    ["north", 1],
    ["south", 2],
  ]);
  const b = query("B", [
    ["north", 3],
    ["south", 4],
  ]);
  const c = query("C", [
    ["south", 6],
    ["west", 5],
  ]);

  it("draws a series for every query, not only one", () => {
    const data = barData([a, b, c], "en");
    expect(data?.series.map((s) => s.name)).toEqual(["value (A)", "value (B)", "value (C)"]);
    expect(data?.categories).toEqual(["north", "south", "west"]);
    // Each query's values stand under the category of the same name.
    expect(data?.series.map((s) => s.values)).toEqual([
      [1, 2, null],
      [3, 4, null],
      [null, 6, 5],
    ]);
    // Each bar's category remembers the result and row it came from.
    expect(data?.origins.map((o) => [frameRef(o.frame, [a, b, c]), o.row])).toEqual([
      ["A", 0],
      ["A", 1],
      ["C", 1],
    ]);
  });

  it("shares no category of values that were not read between results", () => {
    const left = query("A", [
      ["(binary, 16 B)", 1],
      ["north", 2],
    ]);
    const right = query("B", [
      ["(binary, 16 B)", 3],
      ["north", 4],
    ]);
    expect(barData([left, right], "en")?.series.map((s) => s.values)).toEqual([
      [1, 2, null],
      [null, 4, 3],
    ]);
  });

  it("matches a category a result has twice in order, as one result keeps every row", () => {
    const twice = query("A", [
      ["x", 1],
      ["x", 2],
    ]);
    const other = query("B", [
      ["x", 3],
      ["y", 4],
    ]);
    const data = barData([twice, other], "en");
    expect(data?.categories).toEqual(["x", "x", "y"]);
    expect(data?.series.map((s) => s.values)).toEqual([
      [1, 2, null],
      [3, null, 4],
    ]);
  });

  it("keeps a single query's look: one series in the monochrome look, several in the palette", () => {
    expect(barData([a], "en")?.series.map((s) => s.look.colorClass)).toEqual(["series-mono"]);
    expect(barData([a, b, c], "en")?.series.map((s) => s.look.colorClass)).toEqual([
      "series-1",
      "series-2",
      "series-3",
    ]);
  });

  it("draws the bars of all three queries", () => {
    const { container } = renderPanel("bar", [a, b, c]);
    const bars = [...container.querySelectorAll(".bar__rect")];
    // north: A, B; south: A, B, C; west: C.
    expect(bars).toHaveLength(6);
    for (const tone of ["series-1", "series-2", "series-3"]) {
      expect(
        bars.some((bar) => bar.classList.contains(tone)),
        tone,
      ).toBe(true);
    }
  });
});

describe("a bar chart's names and answers", () => {
  it("keeps the names of one query's labelled fields as they are", () => {
    const labelled: Frame = {
      fields: [
        { name: "host", type: "string", values: ["a", "b"] },
        { name: "cpu", type: "number", labels: { instance: "a" }, values: [1, 2] },
        { name: "cpu", type: "number", labels: { instance: "b" }, values: [3, 4] },
      ],
    };
    expect(barData([labelled], "en")?.series.map((s) => s.name)).toEqual([
      'cpu{instance="a"}',
      'cpu{instance="b"}',
    ]);
  });

  it("gives a new answer key when any query's result changes, the same key for the same results", () => {
    const a = query("A", [["north", 1]]);
    const b = query("B", [["north", 2]]);
    const key = answerKey([a, b]);
    expect(answerKey([a, b])).toBe(key);
    expect(answerKey([a, query("B", [["north", 3]])])).not.toBe(key);
    expect(answerKey([query("A", [["north", 1]]), b])).not.toBe(key);
  });
});

function frameRef(frame: Frame, frames: Frame[]): string {
  return ["A", "B", "C"][frames.indexOf(frame)] ?? "?";
}

describe("a pie chart with several queries", () => {
  it("takes the slices of every result of categories", () => {
    const slices = pieSlices(
      [
        query("A", [
          ["north", 1],
          ["south", 2],
        ]),
        query("B", [
          ["east", 3],
          ["west", 4],
        ]),
      ],
      NONE,
      "last",
      "en",
    );
    expect(slices.map((s) => [s.name, s.value])).toEqual([
      ["north", 1],
      ["south", 2],
      ["east", 3],
      ["west", 4],
    ]);
  });

  it("tells slices of the same name from several results apart by their query", () => {
    const slices = pieSlices(
      [
        query("A", [
          ["north", 1],
          ["south", 2],
        ]),
        query("B", [
          ["north", 3],
          ["west", 4],
        ]),
      ],
      NONE,
      "last",
      "en",
    );
    expect(slices.map((s) => s.name)).toEqual(["north (A)", "south", "north (B)", "west"]);
  });

  it("numbers them by position when the queries are not named", () => {
    const plain = (rows: [string, number][]): Frame => ({
      fields: [
        { name: "region", type: "string", values: rows.map(([name]) => name) },
        { name: "value", type: "number", values: rows.map(([, value]) => value) },
      ],
    });
    const slices = pieSlices(
      [
        plain([
          ["north", 1],
          ["south", 2],
        ]),
        plain([
          ["north", 3],
          ["east", 4],
        ]),
      ],
      NONE,
      "last",
      "en",
    );
    expect(slices.map((s) => s.name)).toEqual(["north (1)", "south", "north (2)", "east"]);
  });
});

describe("free colours", () => {
  const steps: Thresholds = {
    mode: "absolute",
    steps: [
      { value: null, tone: "ok" },
      { value: 50, tone: "critical", color: "#e0115f" },
    ],
  };

  it("are drawn as series-free with the colour, tones and the palette as their classes", () => {
    expect(colorLook(FREE)).toEqual({ colorClass: FREE_CLASS, freeColor: FREE });
    expect(colorLook("warn")).toEqual({ colorClass: "tone--warn", freeColor: null });
    expect(colorLook(undefined, 2)).toEqual({ colorClass: "series-3", freeColor: null });
    expect(seriesColor({ color: FREE }, 0, 3, false)).toEqual({
      colorClass: FREE_CLASS,
      freeColor: FREE,
    });
  });

  it("come from a threshold step, and a mapping's tone wins over the step", () => {
    const high = displayValue(80, "number", { thresholds: steps }, "en");
    expect(high.color).toBe("#e0115f");
    expect(displayColor(high)).toEqual({ colorClass: FREE_CLASS, freeColor: "#e0115f" });
    const low = displayValue(10, "number", { thresholds: steps }, "en");
    expect(low.color).toBeUndefined();
    expect(valueColor(low, colorLook(FREE))).toEqual({ colorClass: "tone--ok", freeColor: null });
    const mapped = displayValue(
      80,
      "number",
      { thresholds: steps, mappings: [{ type: "value", value: "80", tone: "warn" }] },
      "en",
    );
    expect(displayColor(mapped)).toEqual({ colorClass: "tone--warn", freeColor: null });
    expect(valueColor(undefined, colorLook(FREE)).freeColor).toBe(FREE);
  });

  it("carry their tint and black or white text from the tokens", () => {
    expect(freeColorVars(null)).toEqual({});
    expect(freeColorVars("#ffeb3b")).toEqual({
      "--free-color": "#ffeb3b",
      "--free-bg": "#ffeb3b38",
      "--free-on": "var(--free-on-light)",
    });
    expect(freeColorVars("#1a237e")["--free-on"]).toBe("var(--free-on-dark)");
  });

  const override: FieldConfig = {
    defaults: {},
    overrides: [{ matcher: { type: "name", value: "value" }, properties: { color: FREE } }],
  };
  const timed: Frame = {
    fields: [
      { name: "time", type: "time", values: [0, 50_000, 100_000] },
      { name: "value", type: "number", values: [4, 8, 6] },
    ],
  };
  const words: Frame = {
    fields: [
      { name: "time", type: "time", values: [0, 50_000] },
      { name: "value", type: "string", values: ["blue", "green"] },
    ],
  };
  const cases: [string, Frame[], string, Record<string, unknown>][] = [
    ["bar", [query("A", [["north", 1]])], ".bar__rect", {}],
    ["piechart", [timed], ".pie__slice", {}],
    ["stat", [timed], ".stat__item", { colorMode: "background" }],
    ["stat", [timed], ".stat__sparkline g", { graphMode: "area" }],
    ["gauge", [timed], ".gauge__value-arc", {}],
    ["bargauge", [timed], ".bargauge__fill", {}],
    ["histogram", [timed], ".bar__rect", {}],
    ["state-timeline", [words], ".state__cell", {}],
  ];

  it.each(cases)("reach the %s panel through an override", (type, frames, selector, options) => {
    const { container } = renderPanel(type, frames, override, options);
    const marks = [...container.querySelectorAll(selector)];
    expect(marks.length, `${type} draws ${selector}`).toBeGreaterThan(0);
    for (const mark of marks) {
      expect(mark.classList.contains(FREE_CLASS), `${type}: ${mark.getAttribute("class")}`).toBe(
        true,
      );
      expect(freeColorOf(mark)).toBe(FREE);
    }
  });
});

describe("a bar chart's values with several queries (#657)", () => {
  // Eight regions of three queries: each bar's slot is narrower than its value written straight.
  const regions = ["n", "e", "s", "w", "ne", "nw", "se", "sw"];
  const results = ["A", "B", "C"].map((refId, q) =>
    query(
      refId,
      regions.map((region, row): [string, number] => [region, 10_001 + q * 100 + row]),
    ),
  );

  it("writes the value of every bar of every query", () => {
    const { container } = renderPanel("bar", results, NONE, { showValues: true });
    const bars = container.querySelectorAll(".bar__rect");
    expect(bars).toHaveLength(24);
    const written = [...container.querySelectorAll(".bar__svg text")].map((t) => t.textContent);
    for (const [q] of ["A", "B", "C"].entries()) {
      for (const [row] of regions.entries()) {
        const value = 10_001 + q * 100 + row;
        expect(
          written.some((text) => text?.replace(/\D/g, "") === String(value)),
          `value ${value}`,
        ).toBe(true);
      }
    }
    expect(container.querySelector(".panel-note")).toBeNull();
  });

  it("turns a value upright where the bar is narrow, and leaves out only what fits nowhere", () => {
    expect(endPlace(20, 30, 60)).toBe("end");
    expect(endPlace(40, 20, 60)).toBe("endTurned");
    // Narrower than a line of text, or longer than the room above the bars.
    expect(endPlace(40, 10, 60)).toBeNull();
    expect(endPlace(80, 20, 60)).toBeNull();
  });

  it("says how many values it left out", () => {
    const many = ["A", "B", "C"].map((refId) =>
      query(
        refId,
        Array.from({ length: 40 }, (_, row): [string, number] => [`r${row}`, 123_456 + row]),
      ),
    );
    const { container } = renderPanel("bar", many, NONE, { showValues: true });
    expect(container.querySelector(".panel-note")?.textContent).toMatch(/120/);
    expect(container.querySelectorAll(".bar__value")).toHaveLength(0);
  });
});

describe("stacked bars (#658)", () => {
  const values = [
    [1, 2, null],
    [3, -4, 5],
  ];

  it("stand side by side when stacking is off", () => {
    expect(barSegments(values, 3, "none", 0, false)).toEqual([
      [{ from: 0, to: 1 }, { from: 0, to: 2 }, null],
      [
        { from: 0, to: 3 },
        { from: 0, to: -4 },
        { from: 0, to: 5 },
      ],
    ]);
  });

  it("pile positive values up and negative ones down", () => {
    expect(barSegments(values, 3, "normal", 0, false)).toEqual([
      [{ from: 0, to: 1 }, { from: 0, to: 2 }, null],
      [
        { from: 1, to: 4 },
        { from: 0, to: -4 },
        { from: 0, to: 5 },
      ],
    ]);
  });

  it("stack shares to 100 % of each category", () => {
    const [first, second] = barSegments(values, 3, "percent", 0, false);
    expect(first?.[0]).toEqual({ from: 0, to: 25 });
    expect(second?.[0]).toEqual({ from: 25, to: 100 });
    expect(first?.[1]?.to).toBeCloseTo((2 / 6) * 100);
    expect(second?.[1]?.to).toBeCloseTo((-4 / 6) * 100);
    expect(second?.[2]).toEqual({ from: 0, to: 100 });
  });

  it("is an option of the panel, off unless chosen", () => {
    const plugin = getPanel("bar") as AnyPanelPlugin;
    expect(plugin.options({})).toMatchObject({ stacking: "none" });
    expect(plugin.options({ stacking: "percent" })).toMatchObject({ stacking: "percent" });
    expect(plugin.options({ stacking: "sideways" })).toMatchObject({ stacking: "none" });
  });

  it("draws one bar per category with the queries on each other", () => {
    const a = query("A", [
      ["north", 1],
      ["south", 2],
    ]);
    const b = query("B", [
      ["north", 3],
      ["south", 4],
    ]);
    const { container } = renderPanel("bar", [a, b], NONE, { stacking: "normal" });
    const bars = [...container.querySelectorAll(".bar__rect")];
    expect(bars).toHaveLength(4);
    const at = (bar: Element, name: string) => Number(bar.getAttribute(name));
    const [northA, northB] = bars;
    // The same column, B standing on A.
    expect(at(northA as Element, "x")).toBe(at(northB as Element, "x"));
    expect(at(northB as Element, "y") + at(northB as Element, "height")).toBeCloseTo(
      at(northA as Element, "y"),
    );
  });

  it("leave parts without height unwritten, without a note that values were left out", () => {
    const a = query("A", [
      ["north", 0],
      ["south", 2],
    ]);
    const b = query("B", [
      ["north", 0],
      ["south", 4],
    ]);
    for (const stacking of ["normal", "percent"]) {
      const { container, unmount } = renderPanel("bar", [a, b], NONE, {
        stacking,
        showValues: true,
      });
      expect(container.querySelector(".panel-note"), stacking).toBeNull();
      expect(container.querySelectorAll(".bar__value"), stacking).toHaveLength(2);
      unmount();
    }
  });

  it("write each part's share when stacked to 100 %", () => {
    const a = query("A", [["north", 1]]);
    const b = query("B", [["north", 3]]);
    const { container } = renderPanel("bar", [a, b], NONE, {
      stacking: "percent",
      showValues: true,
    });
    const written = [...container.querySelectorAll(".bar__value")].map((t) => t.textContent);
    expect(written).toEqual(["25%", "75%"]);
  });

  it("writes values inside the parts that hold them", () => {
    expect(insidePlace(20, 40, 20)).toBe("inside");
    expect(insidePlace(40, 20, 60)).toBe("insideTurned");
    expect(insidePlace(40, 10, 10)).toBeNull();
  });
});

describe("a pie chart's colour overrides (#659)", () => {
  const regions = query("A", [
    ["north", 1],
    ["south", 2],
    ["west", 3],
  ]);
  const looks = (config: FieldConfig) => {
    const slices = pieSlices([regions], config, "last", "en");
    return slices.map((slice, index) => sliceLook(slice, index, slices.length));
  };

  it("colour one slice through an override of its name", () => {
    const config: FieldConfig = {
      defaults: {},
      overrides: [{ matcher: { type: "name", value: "south" }, properties: { color: FREE } }],
    };
    expect(looks(config)).toEqual([
      { colorClass: "series-1", freeColor: null },
      { colorClass: FREE_CLASS, freeColor: FREE },
      { colorClass: "series-3", freeColor: null },
    ]);
  });

  it("colour the slices of a field through an override of the field or a fixed colour", () => {
    const byField: FieldConfig = {
      defaults: {},
      overrides: [{ matcher: { type: "name", value: "value" }, properties: { color: FREE } }],
    };
    expect(looks(byField).every((look) => look.freeColor === FREE)).toBe(true);
    expect(looks({ defaults: { color: "warn" }, overrides: [] })).toEqual(
      Array.from({ length: 3 }, () => ({ colorClass: "tone--warn", freeColor: null })),
    );
  });

  it("apply in their usual order, a later override for the field winning over one for a name", () => {
    const config: FieldConfig = {
      defaults: {},
      overrides: [
        { matcher: { type: "name", value: "south" }, properties: { color: FREE } },
        { matcher: { type: "name", value: "value" }, properties: { color: "warn" } },
      ],
    };
    expect(looks(config).map((look) => look.colorClass)).toEqual([
      "tone--warn",
      "tone--warn",
      "tone--warn",
    ]);
  });

  it("reach the drawn slices", () => {
    const config: FieldConfig = {
      defaults: {},
      overrides: [{ matcher: { type: "name", value: "west" }, properties: { color: FREE } }],
    };
    const { container } = renderPanel("piechart", [regions], config);
    const slices = [...container.querySelectorAll(".pie__slice")];
    expect(slices).toHaveLength(3);
    expect(slices.map((slice) => freeColorOf(slice))).toEqual(["", "", FREE]);
  });
});
