import { parseTime, type StepKind } from "../../analysis/steps";
import type { DocumentSet, Field, FieldSchema, GraphSet } from "../../api/generated/shapes";
import { projectionPaths } from "../../documents/projection";
import { schemaOf } from "../../documents/schema";
import type { MessageKey } from "../../i18n/i18n";
import { fixStep, trendIssue, trendX } from "../trend/trendData";
import type { FrameNeeds, Needs } from "./entry";
import type { Facts, FrameFacts } from "./facts";

/**
 * Whether a type fits a result, and if not, why, and which visible step would make it fit (board
 * ChartPicker09, frame 6). One table of needs per type (`entry.ts`) and this one function answer
 * it for every type. A step is only ever offered; nothing is converted here or on the server.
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

function frameFits(needs: FrameNeeds, frame: FrameFacts): boolean {
  // Without rows there is no value to tell a field's type by (a number can arrive as text), so
  // nothing is held against such a table.
  if (frame.rows === 0) return true;
  const { time, numbers, texts } = frame;
  if (needs.traceList === true && !frame.traceList) return false;
  if (needs.time === true && time === undefined) return false;
  if (numbers.length < (needs.numbers ?? 0)) return false;
  if (needs.value === true && frame.frame.fields.every((field) => field === time)) return false;
  if (needs.place === true && texts.length === 0 && numbers.length < 2) return false;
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

/** The step that makes a table of a result of another shape. */
function tableStep(facts: Facts): Unfit["step"] {
  const [documents] = facts.documents;
  if (documents !== undefined) {
    const columns = leafPaths(documents.documents).map((path) => ({ path }));
    return columns.length === 0
      ? undefined
      : { kind: { type: "toFrame", frame: documents.name, columns }, name: NAMES.toFrame };
  }
  const [graph] = facts.graphs;
  if (graph !== undefined) {
    return {
      kind: { type: "toFrame", frame: graph.name, rows: "nodes", ...graphColumns(graph.graph) },
      name: NAMES.graphToFrame,
    };
  }
  const [trace] = facts.traces;
  return trace === undefined
    ? undefined
    : { kind: { type: "spanTable", frame: trace.name }, name: NAMES.spanTable };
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

/** Why no table of the result meets `needs`, by the first table: the one people look at. */
function frameReason(needs: FrameNeeds, frame: FrameFacts): Unfit {
  const { refId, numbers, texts, time } = frame;
  if (needs.traceList === true) {
    return { need: "picker.need.trace" };
  }
  if (needs.time === true && time === undefined) {
    const text = texts.find(readsAsTime);
    return {
      need: "picker.need.time",
      have: "picker.have.noTime",
      ...(text === undefined
        ? {}
        : {
            step: {
              kind: {
                type: "convert",
                frame: refId,
                conversions: [{ field: text.name, to: "time" }],
              },
              name: NAMES.convert,
            },
          }),
    };
  }
  if (needs.place === true) {
    return { need: "picker.need.place" };
  }
  const wanted = needs.numbers ?? 0;
  if (numbers.length < wanted) {
    const by = texts[0];
    return {
      need: wanted > 1 ? "picker.need.numbers" : "picker.need.number",
      have: numbers.length === 0 ? "picker.have.noNumber" : "picker.have.oneNumber",
      ...(numbers.length > 0 || by === undefined
        ? {}
        : {
            step: {
              kind: {
                type: "group",
                frame: refId,
                by: [by.name],
                aggregations: [{ field: by.name, op: "count" }],
              },
              name: NAMES.group,
            },
          }),
    };
  }
  if (needs.ascending === true) {
    const issue = trendIssue(frame.frame, trendX(frame.frame));
    const kind = issue === null ? null : fixStep(frame.frame, issue);
    return {
      need: "picker.need.ascending",
      ...(kind === null
        ? {}
        : { step: { kind, name: kind.type === "sort" ? NAMES.sort : NAMES.group } }),
    };
  }
  return { need: "picker.need.value" };
}

/** Null when the type fits; else the reason, with the step that would make it fit. */
export function unfitReason(needs: Needs, facts: Facts): Unfit | null {
  if (Object.keys(needs).length === 0) return null;
  const { shapes } = facts;
  // Without a result only the shapes the sources can give are known.
  if (!facts.known) {
    const fits = shapes.some((shape) => needs[shape] !== undefined);
    return fits ? null : { need: shapeNeed(needs) };
  }
  if (needs.documents === true && facts.documents.length > 0) return null;
  if (needs.trace === true && facts.traces.length > 0) return null;
  const paths = needs.graph === "paths";
  if (
    needs.graph !== undefined &&
    facts.graphs.some(({ graph }) => !paths || "held" in graph || (graph.paths?.length ?? 0) > 0)
  ) {
    return null;
  }
  const { frame } = needs;
  if (frame !== undefined && facts.frames.some((f) => frameFits(frame, f))) return null;

  if (paths && facts.graphs.length > 0) {
    return { need: "picker.need.paths", have: "picker.have.noPaths" };
  }
  const first = facts.frames.find((f) => f.rows > 0) ?? facts.frames[0];
  if (frame !== undefined && first !== undefined) return frameReason(frame, first);
  const have = HAVE[shapes[0] ?? "frame"];
  if (frame !== undefined && frame.traceList !== true) {
    const step = tableStep(facts);
    return { need: shapeNeed(needs), have, ...(step === undefined ? {} : { step }) };
  }
  if (needs.graph !== undefined) {
    const trace = facts.traces[0];
    return {
      need: "picker.need.graph",
      have,
      ...(trace === undefined || paths
        ? {}
        : { step: { kind: { type: "serviceMap", frame: trace.name }, name: NAMES.serviceMap } }),
    };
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
