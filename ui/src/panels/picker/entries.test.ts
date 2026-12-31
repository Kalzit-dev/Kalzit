import { describe, expect, it } from "vitest";
import { PANELS } from "../registry";
import { ENTRIES } from "./entries";
import { neededShapes } from "./entry";

describe("chart picker entries", () => {
  it("has exactly one entry per panel type", () => {
    expect(ENTRIES.map((entry) => entry.type).sort()).toEqual(
      PANELS.map((panel) => panel.type).sort(),
    );
  });

  it.each(PANELS.map((panel) => [panel.type, panel] as const))(
    "%s needs the shapes its panel draws",
    (type, panel) => {
      const entry = ENTRIES.find((one) => one.type === type);
      // Trace also lists traces that came as a table (summariesOfFrame), without a shape of it.
      const shapes = type === "trace" ? ["frame", ...panel.shapes] : [...panel.shapes];
      expect(entry === undefined ? [] : [...neededShapes(entry.needs)].sort()).toEqual(
        panel.standalone === true ? [] : shapes.sort(),
      );
    },
  );
});
