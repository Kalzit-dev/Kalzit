import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { Frame } from "../api/generated/shapes";
import { displayValue, type FieldConfig, parseFieldConfig } from "./fieldConfig/fieldConfig";
import { FREE_CLASS } from "./fieldConfig/seriesColor";
import { nameFrame } from "./frame";
import { decodeCountries } from "./map/countries";
import { freeOfClass, toneClass } from "./map/graphStyle";
import { newLayer } from "./map/options";
import { mapLayers } from "./map/points";
import { getPanel } from "./registry";
import { resolveStyles } from "./timeseries/styles";
import type { AnyPanelPlugin } from "./types";

/**
 * A custom colour (`#rrggbb`) reaches the drawing in every panel that offers colours (#665):
 * as a fixed colour, as a threshold step's colour and as a value mapping's colour.
 */

const HEX = "#2a9d8f";
const NONE: FieldConfig = { defaults: {}, overrides: [] };

function renderPanel(
  type: string,
  frames: Frame[],
  fieldConfig: FieldConfig,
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

const timed: Frame = {
  fields: [
    { name: "time", type: "time", values: [0, 50_000, 100_000] },
    { name: "value", type: "number", values: [4, 8, 6] },
  ],
};
const words: Frame = {
  fields: [
    { name: "time", type: "time", values: [0, 50_000] },
    { name: "value", type: "string", values: ["up", "up"] },
  ],
};
const regions: Frame = (() => {
  const frame: Frame = {
    fields: [
      { name: "region", type: "string", values: ["north", "south"] },
      { name: "value", type: "number", values: [4, 8] },
    ],
  };
  nameFrame(frame, "A");
  return frame;
})();
const points: Frame = {
  fields: [
    { name: "x", type: "number", values: [1, 2, 3] },
    { name: "value", type: "number", values: [4, 8, 6] },
  ],
};

/** Every value falls in the step of the free colour. */
const byThreshold: FieldConfig = {
  defaults: {
    thresholds: {
      mode: "absolute",
      steps: [
        { value: null, tone: "ok" },
        { value: 0, tone: "neutral", color: HEX },
      ],
    },
  },
  overrides: [],
};
/** Every value is mapped to the free colour. */
const byMapping: FieldConfig = {
  defaults: {
    mappings: [
      { type: "range", from: null, to: null, color: HEX },
      { type: "value", value: "up", color: HEX },
    ],
  },
  overrides: [],
};
const byFixed: FieldConfig = { defaults: { color: HEX }, overrides: [] };

type Case = [string, Frame[], string, FieldConfig, Record<string, unknown>];

const cases: Case[] = [
  ["bar", [regions], ".bar__rect", byFixed, {}],
  ["bar", [regions], ".bar__rect", byThreshold, {}],
  ["bar", [regions], ".bar__rect", byMapping, {}],
  ["piechart", [regions], ".pie__slice", byFixed, {}],
  ["piechart", [regions], ".pie__slice", byMapping, {}],
  ["stat", [timed], ".stat__item", byFixed, { colorMode: "background" }],
  ["stat", [timed], ".stat__item", byThreshold, { colorMode: "background" }],
  ["stat", [timed], ".stat__item", byMapping, { colorMode: "background" }],
  ["gauge", [timed], ".gauge__value-arc", byThreshold, {}],
  ["gauge", [timed], ".gauge__value-arc", byMapping, {}],
  ["bargauge", [timed], ".bargauge__fill", byFixed, {}],
  ["bargauge", [timed], ".bargauge__fill", byThreshold, {}],
  ["bargauge", [timed], ".bargauge__fill", byMapping, {}],
  ["histogram", [timed], ".bar__rect", byFixed, {}],
  ["state-timeline", [words], ".state__cell", byFixed, {}],
  ["state-timeline", [words], ".state__cell", byMapping, {}],
  ["state-timeline", [timed], ".state__cell", byThreshold, {}],
  ["status-history", [timed], ".state__cell", byThreshold, {}],
  ["status-history", [timed], ".state__cell", byMapping, {}],
  ["xy", [points], ".xy__point", byFixed, {}],
];

describe("a custom hex colour", () => {
  it.each(cases)("reaches the %s panel's marks", (type, frames, selector, config, options) => {
    const { container } = renderPanel(type, frames, config, options);
    const marks = [...container.querySelectorAll(selector)];
    expect(marks.length, `${type} draws ${selector}`).toBeGreaterThan(0);
    for (const mark of marks) {
      expect(mark.classList.contains(FREE_CLASS), `${type}: ${mark.getAttribute("class")}`).toBe(
        true,
      );
      expect(freeColorOf(mark)).toBe(HEX);
    }
  });

  it.each([
    ["color-background", ".vt__cell--fill", byThreshold],
    ["color-text", ".vt__cell--tone", byMapping],
    ["gauge", ".vt__gauge-bar", byFixed],
  ] as const)("colours a table's cells drawn as %s", (cellDisplay, selector, base) => {
    const config: FieldConfig = { ...base, defaults: { ...base.defaults, cellDisplay } };
    const { container } = renderPanel("table", [points], {
      defaults: {},
      overrides: [{ matcher: { type: "name", value: "value" }, properties: config.defaults }],
    });
    const cells = [...container.querySelectorAll(selector)];
    expect(cells).toHaveLength(3);
    for (const cell of cells) {
      expect(cell.classList.contains(FREE_CLASS)).toBe(true);
      expect(freeColorOf(cell)).toBe(HEX);
    }
  });

  it("colours the time series and the trend through their series styles", () => {
    const series = (options: FieldConfig["defaults"]) => ({
      name: "s",
      times: new Float64Array(),
      values: new Float64Array(),
      options,
    });
    const [fixed] = resolveStyles([series({ color: HEX })]);
    expect(fixed).toMatchObject({ colorClass: FREE_CLASS, freeColor: HEX });
    const [scheme] = resolveStyles([
      series({
        colorScheme: "thresholds",
        thresholds: { mode: "absolute", steps: [{ value: null, tone: "ok", color: HEX }] },
      }),
    ]);
    expect(scheme).toMatchObject({ colorClass: FREE_CLASS, freeColor: HEX });
  });

  it("colours a map's areas by a threshold's colour, a class carrying it", () => {
    const sales: Frame = {
      fields: [
        { name: "land", type: "string", values: ["DE", "FR"] },
        { name: "umsatz", type: "number", values: [5, 7] },
      ],
    };
    const [areas] = mapLayers(
      { frames: [sales] },
      [{ ...newLayer("areas"), valueField: "umsatz", color: "thresholds" }],
      byThreshold,
      decodeCountries(
        new Uint8Array(readFileSync(resolve(import.meta.dirname, "map/outlines/countries.kzc"))),
      ),
    );
    const tones = areas?.areas.map((area) => area.tone) ?? [];
    expect(tones).toHaveLength(2);
    for (const tone of tones) {
      expect(tone).toEqual({ free: HEX });
      expect(toneClass(tone)).toContain(FREE_CLASS);
      expect(freeOfClass(toneClass(tone))).toBe(HEX);
    }
    expect(freeOfClass("tone--ok")).toBeNull();
  });

  it("is read from a mapping, wins over the step, and has no tone of its own", () => {
    const config = parseFieldConfig({
      defaults: {
        thresholds: byThreshold.defaults.thresholds,
        mappings: [
          { type: "value", value: "8", text: "eight", color: "#E0115F", tone: "warn" },
          { type: "value", value: "9", color: "not a colour", tone: "warn" },
        ],
      },
    });
    expect(config.defaults.mappings).toEqual([
      { type: "value", value: "8", text: "eight", color: "#e0115f" },
      { type: "value", value: "9", tone: "warn" },
    ]);
    const mapped = displayValue(8, "number", config.defaults, "en");
    expect(mapped).toMatchObject({ text: "eight", color: "#e0115f", tone: undefined });
    const stepped = displayValue(5, "number", config.defaults, "en");
    expect(stepped).toMatchObject({ color: HEX, tone: "neutral" });
    const toned = displayValue(9, "number", config.defaults, "en");
    expect(toned.tone).toBe("warn");
    expect(toned.color).toBeUndefined();
    expect(displayValue(1, "number", NONE.defaults, "en").color).toBeUndefined();
  });
});
