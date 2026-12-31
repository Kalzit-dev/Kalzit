import { describe, expect, it } from "vitest";
import { ENTRIES } from "./entries";
import { factsOf } from "./facts";
import { unfitReason } from "./needs";
import { factsFor, type RESULTS } from "./test/results";

const needsOf = (type: string) => ENTRIES.find((entry) => entry.type === type)?.needs ?? {};
const reason = (type: string, name: keyof typeof RESULTS) =>
  unfitReason(needsOf(type), factsFor(name));
const fitting = (name: keyof typeof RESULTS) =>
  ENTRIES.filter((entry) => unfitReason(entry.needs, factsFor(name)) === null)
    .map((entry) => entry.type)
    .sort();

describe("which types fit a result", () => {
  it.each([
    [
      "time",
      "bar bargauge gauge heatmap histogram map piechart stat state-timeline status-history table text timeseries trend? xy",
    ],
    ["states", "map state-timeline status-history table text"],
    ["categories", "bar bargauge gauge histogram map piechart stat table text"],
    ["words", "map table text"],
    ["rising", "bar bargauge gauge histogram map piechart stat table text trend xy"],
    ["falling", "bar bargauge gauge histogram map piechart stat table text xy"],
    ["one", "bar bargauge gauge histogram piechart stat table text"],
    ["documents", "distribution document documents map schema text"],
    ["tree", "hierarchy map network text"],
    ["paths", "hierarchy map network path text"],
    ["trace", "text trace"],
  ] as const)("%s: %s", (name, types) => {
    const wanted = types.split(" ").filter((type) => !type.endsWith("?"));
    expect(fitting(name).filter((type) => !types.includes(`${type}?`))).toEqual(wanted);
  });

  it("holds nothing but the shape against a table without rows", () => {
    expect(reason("timeseries", "empty")).toBeNull();
    expect(reason("network", "empty")?.need).toBe("picker.need.graph");
  });

  it("goes by the shapes the sources can give before the first result", () => {
    const facts = factsOf(null, ["documents"]);
    expect(unfitReason(needsOf("documents"), facts)).toBeNull();
    expect(unfitReason(needsOf("bar"), facts)?.need).toBe("picker.need.table");
    expect(unfitReason(needsOf("bar"), facts)?.step).toBeUndefined();
    // Nothing known at all: tables, as before.
    expect(unfitReason(needsOf("bar"), factsOf(null, []))).toBeNull();
  });
});

describe("the reason, and the step that helps", () => {
  it("offers a table made of the documents' own values", () => {
    const unfit = reason("bar", "documents");
    expect(unfit).toMatchObject({ need: "picker.need.table", have: "picker.have.documents" });
    const kind = unfit?.step?.kind;
    if (kind?.type !== "toFrame") throw new Error("no projection offered");
    expect(kind.columns.map((column) => column.path).sort()).toEqual([
      "_id",
      "maker.city",
      "name",
      "price",
    ]);
  });

  it("offers the nodes of a graph as a table, and the spans of a trace", () => {
    expect(reason("table", "tree")?.step?.kind).toEqual({
      type: "toFrame",
      frame: "A",
      rows: "nodes",
      label: "Part",
      columns: [{ path: "@id" }, { path: "name" }],
    });
    expect(reason("table", "trace")?.step?.kind).toEqual({ type: "spanTable", frame: "A" });
    expect(reason("network", "trace")?.step?.kind).toEqual({ type: "serviceMap", frame: "A" });
  });

  it("offers to read text as a time where it is one", () => {
    expect(reason("timeseries", "textTimes")).toMatchObject({
      need: "picker.need.time",
      step: { kind: { type: "convert", conversions: [{ field: "day", to: "time" }] } },
    });
    expect(reason("timeseries", "categories")).toEqual({
      need: "picker.need.time",
      have: "picker.have.noTime",
    });
  });

  it("offers to count where there is only text", () => {
    expect(reason("piechart", "words")).toMatchObject({
      need: "picker.need.number",
      step: {
        kind: { type: "group", by: ["city"], aggregations: [{ field: "city", op: "count" }] },
      },
    });
  });

  it("offers to sort a trend, and never a graph of a table", () => {
    expect(reason("trend", "falling")).toMatchObject({
      need: "picker.need.ascending",
      step: { kind: { type: "sort", by: [{ field: "a" }] } },
    });
    expect(reason("network", "time")).toEqual({
      need: "picker.need.graph",
      have: "picker.have.frame",
    });
    expect(reason("path", "tree")?.need).toBe("picker.need.paths");
    expect(reason("xy", "one")).toMatchObject({ need: "picker.need.numbers" });
  });
});
