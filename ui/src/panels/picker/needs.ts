import { type NamedInput, parseTime, runSteps, type StepKind } from "../../analysis/steps";
import { isRecord } from "../../api/client";
import type { DocumentSet, Field, FieldSchema, GraphSet } from "../../api/generated/shapes";
import { projectionPaths } from "../../documents/projection";
import { schemaOf } from "../../documents/schema";
import type { MessageKey } from "../../i18n/i18n";
import { toNumber } from "../frame";
import { CODE_NAMES, findLatLonKeys, GEOHASH_NAMES, named, POINT_NAMES } from "../map/suggest";
import { fixStep, trendIssue, trendX } from "../trend/trendData";
import type { FrameNeeds, Needs } from "./entry";
import { type Facts, type FrameFacts, factsOf } from "./facts";

/**
 * Whether a type fits a result, and if not, why, and which visible step would make it fit (board
 * ChartPicker09, frame 6). One table of needs per type (`entry.ts`) and this one function answer
 * it for every type. A step is only ever offered, and only where the type fits once it ran;
 * nothing is converted here or on the server.
 */

/** The reason a type does not fit, as texts: what it needs, and what the result is. */
export interface Unfit {
  need: MessageKey;
  /** What the result is instead; left out where the need says it all. */
  have?: MessageKey;
  /** The step that makes it fit, with the name the step list gives it. */
  step?: { kind: StepKind; name: MessageKey };
}

const NAMES = {
  toFrame: "analysis.kind.toFrame",
  graphToFrame: "analysis.kind.graphToFrame",
  spanTable: "analysis.kind.spanTable",
  serviceMap: "analysis.kind.serviceMap",
  convert: "analysis.kind.convert",
  group: "analysis.kind.group",
  sort: "analysis.kind.sort",
} as const satisfies Record<string, MessageKey>;

/** Two numbers one after the other, as a point is written: "48.1, 11.6" or a list of them. */
const PAIR = /^\s*-?\d+(\.\d+)?\s*,\s*-?\d/;

/** Whether the map finds a place in a row, a document or a node, by the names it goes by. */
function hasPlace(value: unknown, depth = 0): boolean {
  if (!isRecord(value)) return false;
  if (value.$type === "point" || value.type === "Point") return true;
  const keys = Object.keys(value);
  const point = named(keys, POINT_NAMES);
  return (
    findLatLonKeys(keys) !== null ||
    named(keys, [...GEOHASH_NAMES, ...CODE_NAMES]) !== undefined ||
    (point !== undefined && PAIR.test(String(value[point]))) ||
    (depth < 2 && Object.values(value).some((own) => hasPlace(own, depth + 1)))
  );
}

/** The first value of every field, as one record. */
const firstRow = ({ frame }: FrameFacts) =>
  Object.fromEntries(
    frame.fields.map(({ name, values }) => [
      name,
      values.find((v) => v !== null && v !== undefined),
    ]),
  );

function frameFits(needs: FrameNeeds, frame: FrameFacts): boolean {
  if (needs.traceList === true) return frame.traceList;
  // Without rows there is no value to tell a field's type by (a number can arrive as text), so
  // nothing is held against such a table.
  if (frame.rows === 0) return true;
  const { time, numbers } = frame;
  if (needs.time === true && time === undefined) return false;
  if (numbers.length < (needs.numbers ?? 0)) return false;
  if (needs.value === true && frame.frame.fields.every((field) => field === time)) return false;
  if (needs.place === true && !hasPlace(firstRow(frame))) return false;
  return needs.ascending !== true || trendIssue(frame.frame, trendX(frame.frame)) === null;
}

/** Fields of a new projection: enough to draw, few enough to read. */
const MAX_COLUMNS = 12;

const CONTAINERS = new Set(["object", "array", "null"]);

/** The paths with values of their own: a projection of an object reads nothing to draw. */
function leafPaths(set: DocumentSet): string[] {
  const schema: FieldSchema[] = schemaOf(set).filter(
    (field) => !field.path.includes("[]") && !CONTAINERS.has(field.types[0]?.name ?? ""),
  );
  return projectionPaths(schema).slice(0, MAX_COLUMNS);
}

function graphColumns({ schema }: GraphSet): { label?: string; columns: { path: string }[] } {
  const label = schema.labels[0];
  const own = label === undefined ? [] : (schema.propertyKeys[label] ?? []);
  return {
    ...(label === undefined ? {} : { label }),
    columns: [{ path: "@id" }, ...own.slice(0, MAX_COLUMNS - 1).map((path) => ({ path }))],
  };
}

/** Rows, documents and nodes an offered step is tried on. */
const TRIED = 50;

/** The columns of the server's `spanTable` that a type can need: its time, its number, a text. */
const SPAN_TABLE = factsOf(
  {
    frames: [
      {
        name: "",
        frame: {
          fields: [
            { name: "service", type: "string", values: [""] },
            { name: "start", type: "time", values: [0] },
            { name: "duration", type: "number", values: [0] },
          ],
        },
      },
    ],
    documents: [],
    graphs: [],
    traces: [],
  },
  [],
);

/** Whether a type fits once `kind` ran over `input`, tried on its first rows. */
function fitsAfter(kind: StepKind, input: NamedInput, needs: Needs): boolean {
  const run = runSteps([{ id: "", ...kind }], [input]);
  const after = factsOf(run, []);
  // A graph its source holds has no nodes here: only what needs no field is sure to fit.
  const sure = after.frames[0]?.rows !== 0 || Object.keys(needs.frame ?? {}).length === 0;
  return run.failed === undefined && sure && fits(needs, after);
}

/**
 * The step that makes a table of a result of another shape. Whether its values ascend shows only
 * once it ran over all of them, so it is not offered for a type that needs that.
 */
function tableStep(needs: Needs, facts: Facts): Unfit["step"] {
  if (needs.frame?.ascending === true) return undefined;
  const [set] = facts.documents;
  if (set !== undefined) {
    const { name, documents } = set;
    const columns = leafPaths(documents).map((path) => ({ path }));
    const kind: StepKind = { type: "toFrame", frame: name, columns };
    const tried = { ...documents, documents: documents.documents.slice(0, TRIED) };
    return columns.length > 0 && fitsAfter(kind, { name, documents: tried }, needs)
      ? { kind, name: NAMES.toFrame }
      : undefined;
  }
  const [held] = facts.graphs;
  if (held !== undefined) {
    const { name, graph } = held;
    const { label, columns } = graphColumns(graph);
    const kind: StepKind = {
      type: "toFrame",
      frame: name,
      rows: "nodes",
      ...(label === undefined ? {} : { label }),
      columns,
    };
    const nodes = graph.nodes
      .filter((node) => label === undefined || node.labels.includes(label))
      .slice(0, TRIED);
    return fitsAfter(kind, { name, graph: { ...graph, nodes, edges: [] } }, needs)
      ? { kind, name: NAMES.graphToFrame }
      : undefined;
  }
  // Only the server runs the steps of a trace, so what they give is known, not tried.
  const [trace] = facts.traces;
  return trace !== undefined && fits(needs, SPAN_TABLE)
    ? { kind: { type: "spanTable", frame: trace.name }, name: NAMES.spanTable }
    : undefined;
}

/** Looks at the first few values: text such as "2026-12-31 08:00" that reads as a time. */
function readsAsTime({ values }: Field): boolean {
  const seen = values.filter((v) => typeof v === "string" && v !== "").slice(0, 5) as string[];
  return seen.length > 0 && seen.every((v) => /\d{4}/.test(v) && parseTime(v, undefined) !== null);
}

const HAVE: Record<"documents" | "graph" | "trace" | "frame", MessageKey> = {
  frame: "picker.have.frame",
  documents: "picker.have.documents",
  graph: "picker.have.graph",
  trace: "picker.have.trace",
};

/** The step that makes a table fit: text read as a time, rows counted, or X put in order. */
function frameStep(needs: FrameNeeds, facts: FrameFacts): Unfit["step"] {
  const { refId, frame, numbers, texts, time } = facts;
  if (needs.ascending === true) {
    const x = trendX(frame);
    const issue = trendIssue(frame, x);
    const kind = issue === null ? null : fixStep(frame, issue);
    if (kind === null || x === undefined) return undefined;
    if (kind.type === "sort") {
      // Sorted, a value that is there twice still does not ascend.
      const values = x.values.map(toNumber).filter((value) => value !== null);
      return new Set(values).size < values.length
        ? undefined
        : { kind: { ...kind, frame: refId }, name: NAMES.sort };
    }
    return { kind: { ...kind, frame: refId } as StepKind, name: NAMES.group };
  }
  const missing = needs.time === true && time === undefined;
  const text = missing ? texts.find(readsAsTime) : numbers.length > 0 ? undefined : texts[0];
  if (text === undefined) return undefined;
  const { name } = text;
  const kind: StepKind = missing
    ? { type: "convert", frame: refId, conversions: [{ field: name, to: "time" }] }
    : { type: "group", frame: refId, by: [name], aggregations: [{ field: name, op: "count" }] };
  const tried = {
    fields: frame.fields.map((field) => ({ ...field, values: field.values.slice(0, TRIED) })),
  };
  return fitsAfter(kind, { name: refId, frame: tried }, { frame: needs })
    ? { kind, name: missing ? NAMES.convert : NAMES.group }
    : undefined;
}

/** Why no table of the result meets `needs`, by the first table: the one people look at. */
function frameReason(needs: FrameNeeds, { numbers, time }: FrameFacts): Omit<Unfit, "step"> {
  if (needs.traceList === true) return { need: "picker.need.trace" };
  if (needs.time === true && time === undefined) {
    return { need: "picker.need.time", have: "picker.have.noTime" };
  }
  if (needs.place === true) return { need: "picker.need.place" };
  if (needs.ascending === true) return { need: "picker.need.ascending" };
  const wanted = needs.numbers ?? 0;
  return numbers.length < wanted
    ? {
        need: wanted > 1 ? "picker.need.numbers" : "picker.need.number",
        have: numbers.length === 0 ? "picker.have.noNumber" : "picker.have.oneNumber",
      }
    : { need: "picker.need.value" };
}

/** Whether a type draws something of the result. */
function fits(needs: Needs, facts: Facts): boolean {
  const { frame, documents, graph } = needs;
  if (Object.keys(needs).length === 0) return true;
  // Without a result only the shapes the sources can give are known. A list of traces comes from
  // a trace source, not from any that gives tables.
  if (!facts.known) {
    return facts.shapes.some(
      (shape) => needs[shape] !== undefined && (shape !== "frame" || frame?.traceList !== true),
    );
  }
  return (
    (needs.trace === true && facts.traces.length > 0) ||
    (documents !== undefined &&
      facts.documents.some(
        ({ documents: set }) =>
          documents !== "places" ||
          set.documents.length === 0 ||
          set.documents.slice(0, TRIED).some((document) => hasPlace(document)),
      )) ||
    (graph !== undefined &&
      facts.graphs.some(
        ({ graph: set }) =>
          graph === "any" ||
          "held" in set ||
          (graph === "paths"
            ? (set.paths?.length ?? 0) > 0
            : set.nodes.length === 0 || set.nodes.some((node) => hasPlace(node.properties))),
      )) ||
    (frame !== undefined && facts.frames.some((one) => frameFits(frame, one)))
  );
}

/** Null when the type fits; else the reason, with the step that would make it fit. */
export function unfitReason(needs: Needs, facts: Facts): Unfit | null {
  if (fits(needs, facts)) return null;
  if (!facts.known) return { need: shapeNeed(needs) };
  const { frame, graph } = needs;
  if (graph === "paths" && facts.graphs.length > 0) {
    return { need: "picker.need.paths", have: "picker.have.noPaths" };
  }
  const withStep = (reason: Omit<Unfit, "step">, step: Unfit["step"]): Unfit =>
    step === undefined ? reason : { ...reason, step };
  const first = facts.frames.find((f) => f.rows > 0) ?? facts.frames[0];
  if (frame !== undefined && first !== undefined) {
    return withStep(frameReason(frame, first), frameStep(frame, first));
  }
  // The map draws every shape: what is missing is the place, not the table.
  if (frame?.place === true) return { need: "picker.need.place" };
  const have = HAVE[facts.shapes[0] ?? "frame"];
  if (frame !== undefined && frame.traceList !== true) {
    return withStep({ need: shapeNeed(needs), have }, tableStep(needs, facts));
  }
  if (graph !== undefined) {
    const trace = facts.traces[0];
    return withStep(
      { need: "picker.need.graph", have },
      trace === undefined || graph !== "any"
        ? undefined
        : { kind: { type: "serviceMap", frame: trace.name }, name: NAMES.serviceMap },
    );
  }
  // Traces and documents come from their sources only: what the result is instead changes nothing.
  return { need: needs.trace === true ? "picker.need.trace" : "picker.need.documents" };
}

/** What a type needs where the result has none of its shapes. */
function shapeNeed({ frame, graph, trace }: Needs): MessageKey {
  if (frame !== undefined && frame.traceList !== true) {
    return frame.time === true ? "picker.need.tableTime" : "picker.need.table";
  }
  if (graph !== undefined) return "picker.need.graph";
  return trace === true ? "picker.need.trace" : "picker.need.documents";
}
