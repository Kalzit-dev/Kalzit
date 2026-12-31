import { describe, expect, it } from "vitest";
import { ENTRIES } from "./entries";
import { factsOf } from "./facts";
import { unfitReason } from "./needs";
import { acyclic, MAX_SUGGESTIONS, suggestionsFor } from "./suggest";
import { factsFor, frames, RESULTS, TREE, timed } from "./test/results";

const types = (name: keyof typeof RESULTS) => suggestionsFor(factsFor(name)).map((s) => s.type);

describe("suggestions for a result", () => {
  it.each([
    ["time", ["timeseries", "stat", "table"]],
    ["states", ["state-timeline", "status-history", "table"]],
    ["categories", ["bar", "piechart", "bargauge", "table"]],
    ["one", ["stat", "gauge", "bargauge", "table"]],
    ["rising", ["trend", "xy", "histogram", "table"]],
    ["falling", ["xy", "histogram", "table"]],
    ["words", ["table"]],
    ["places", ["map", "table"]],
    ["documents", ["documents", "schema", "distribution"]],
    ["tree", ["network", "hierarchy"]],
    ["paths", ["path", "network"]],
    ["trace", ["trace"]],
  ] as const)("%s", (name, expected) => {
    const found = types(name);
    expect(found[0]).toBe(expected[0]);
    expect(expected.filter((type) => !found.includes(type))).toEqual([]);
  });

  it("draws a few points in time as bars, and many series as density", () => {
    expect(suggestionsFor(factsOf(frames(timed(7)), []))[0]?.type).toBe("bar");
    expect(suggestionsFor(factsOf(frames(timed(200, 25)), [])).map((s) => s.type)).toContain(
      "heatmap",
    );
  });

  it("names the query where the queries answered in different shapes", () => {
    expect(
      suggestionsFor(factsFor("mixed"))
        .slice(0, 2)
        .map((s) => [s.type, s.refId]),
    ).toEqual([
      ["network", "B"],
      ["timeseries", "A"],
    ]);
  });

  it("only ever suggests a type that fits, each once and at most six", () => {
    for (const name of Object.keys(RESULTS) as (keyof typeof RESULTS)[]) {
      const facts = factsFor(name);
      const found = suggestionsFor(facts).map((s) => s.type);
      expect(new Set(found).size).toBe(found.length);
      expect(found.length).toBeLessThanOrEqual(MAX_SUGGESTIONS);
      for (const type of found) {
        const needs = ENTRIES.find((entry) => entry.type === type)?.needs;
        expect(
          needs === undefined ? type : unfitReason(needs, facts),
          `${name}: ${type}`,
        ).toBeNull();
      }
    }
  });
});

it("tells a graph without a cycle from one with", () => {
  expect(acyclic(TREE)).toBe(true);
  expect(acyclic({ ...TREE, edges: [...TREE.edges, { from: "d", to: "a" }] })).toBe(false);
});
