import { describe, expect, it } from "vitest";
import { runSteps, type StepKind } from "../../analysis/steps";
import { ENTRIES } from "./entries";
import { factsOf, type PickerResult } from "./facts";
import { unfitReason } from "./needs";
import { factsFor, GRAPH, RESULTS } from "./test/results";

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
      "bar bargauge gauge heatmap histogram piechart stat state-timeline status-history table text timeseries trend? xy",
    ],
    ["states", "state-timeline status-history table text"],
    ["categories", "bar bargauge gauge histogram piechart stat table text"],
    ["words", "table text"],
    ["rising", "bar bargauge gauge histogram piechart stat table text trend xy"],
    ["falling", "bar bargauge gauge histogram piechart stat table text xy"],
    ["one", "bar bargauge gauge histogram piechart stat table text"],
    ["places", "bar bargauge gauge histogram map piechart stat table text trend xy"],
    ["cities", "distribution document documents map schema text"],
    ["documents", "distribution document documents schema text"],
    ["tree", "hierarchy network text"],
    ["paths", "hierarchy network path text"],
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
    // A list of traces comes from a trace source, not from any that gives tables.
    expect(unfitReason(needsOf("trace"), factsOf(null, ["frame"]))?.need).toBe("picker.need.trace");
    expect(unfitReason(needsOf("trace"), factsOf(null, ["trace"]))).toBeNull();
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

/** The result after the step; the server runs those of a trace, with these columns (trace.rs). */
function after(kind: StepKind, before: PickerResult): PickerResult {
  const [trace] = before.traces;
  if (trace !== undefined && kind.type === "serviceMap") {
    return { ...before, traces: [], graphs: [{ name: trace.name, graph: GRAPH }] };
  }
  if (trace !== undefined && kind.type === "spanTable") {
    const { spans } = trace.trace;
    const frame = {
      fields: [
        { name: "traceId", type: "string" as const, values: spans.map((s) => s.traceId) },
        { name: "service", type: "string" as const, values: spans.map((s) => s.service) },
        { name: "start", type: "time" as const, values: spans.map((s) => s.start / 1000) },
        { name: "duration", type: "number" as const, values: spans.map((s) => s.duration / 1000) },
      ],
    };
    return { ...before, traces: [], frames: [{ name: trace.name, frame }] };
  }
  const run = runSteps(
    [{ id: "offered", ...kind }],
    [...before.frames, ...before.documents, ...before.graphs, ...before.traces],
  );
  expect(run.failed).toBeUndefined();
  return run;
}

describe("every offered step", () => {
  const cases = (Object.keys(RESULTS) as (keyof typeof RESULTS)[]).flatMap((name) =>
    ENTRIES.flatMap(({ type, needs }) => {
      const step = unfitReason(needs, factsFor(name))?.step;
      return step === undefined ? [] : [[name, type, needs, step.kind] as const];
    }),
  );

  it("is offered for results of every shape", () => {
    expect(new Set(cases.map(([, , , kind]) => kind.type))).toEqual(
      new Set(["convert", "group", "sort", "toFrame", "spanTable", "serviceMap"]),
    );
  });

  it.each(cases)("makes %s fit %s", (name, _type, needs, kind) => {
    expect(unfitReason(needs, factsOf(after(kind, RESULTS[name]), []))).toBeNull();
  });

  it.each([
    ["states", "timeseries"],
    ["states", "heatmap"],
    ["words", "xy"],
    ["words", "timeseries"],
    ["documents", "timeseries"],
    ["tree", "timeseries"],
    ["tree", "bar"],
    ["trace", "xy"],
    ["fallingTwice", "trend"],
  ] as const)("is left out where it would not do: %s, %s", (name, type) => {
    const unfit = reason(type, name);
    expect(unfit).not.toBeNull();
    expect(unfit?.step).toBeUndefined();
  });

  it("is meant for the query it helps, whatever its table is called", () => {
    const { frame } = RESULTS.falling.frames[0] ?? {};
    if (frame === undefined) throw new Error("no table");
    const facts = factsOf({ ...RESULTS.falling, frames: [{ name: "Q", frame }] }, []);
    expect(unfitReason(needsOf("trend"), facts)?.step?.kind).toMatchObject({ frame: "Q" });
  });
});
