import type { StepsRun } from "../../analysis/steps";
import type { Field, Frame, GraphSet, Shape } from "../../api/generated/shapes";
import { isNumeric, isTimeType, rowCount } from "../frame";
import { isTraceList } from "../registry";

/**
 * What the chart picker reads of a result (board ChartPicker09, frames 5 and 6): the shapes after
 * the panel's steps, and of tables the kinds of their fields. Which types fit, why another does
 * not and what is suggested all come from these facts; nothing here asks a data source.
 */

/** The result after the panel's steps, as the editor holds it for the large preview. */
export type PickerResult = Pick<StepsRun, "frames" | "documents" | "graphs" | "traces">;

export interface FrameFacts {
  /** The query's reference id. */
  refId: string;
  frame: Frame;
  rows: number;
  time: Field | undefined;
  numbers: readonly Field[];
  texts: readonly Field[];
  bools: readonly Field[];
  traceList: boolean;
}

export interface Facts {
  /** Whether there is a result at all; without one a type fits by the shapes its source can give. */
  known: boolean;
  /** The shapes of the result, or those the sources can give. */
  shapes: readonly Shape[];
  frames: readonly FrameFacts[];
  documents: PickerResult["documents"];
  graphs: PickerResult["graphs"];
  traces: PickerResult["traces"];
}

const FRAME_ONLY: readonly Shape[] = ["frame"];

function frameFacts(refId: string, frame: Frame): FrameFacts {
  return {
    refId,
    frame,
    rows: rowCount(frame),
    time: frame.fields.find((field) => isTimeType(field.type)),
    numbers: frame.fields.filter((field) => isNumeric(field.type)),
    texts: frame.fields.filter((field) => field.type === "string"),
    bools: frame.fields.filter((field) => field.type === "bool"),
    traceList: isTraceList(frame),
  };
}

/** `shapes`: what the data sources can give, for a panel without a result yet. */
export function factsOf(result: PickerResult | null, shapes: readonly Shape[]): Facts {
  const { frames = [], documents = [], graphs = [], traces = [] } = result ?? {};
  const held: Shape[] = [
    ...(frames.length > 0 ? (["frame"] as const) : []),
    ...(documents.length > 0 ? (["documents"] as const) : []),
    ...(graphs.length > 0 ? (["graph"] as const) : []),
    ...(traces.length > 0 ? (["trace"] as const) : []),
  ];
  const known = held.length > 0;
  return {
    known,
    shapes: known ? held : shapes.length === 0 ? FRAME_ONLY : shapes,
    frames: frames.map(({ name, frame }) => frameFacts(name, frame)),
    documents,
    graphs,
    traces,
  };
}

/** A graph a data source holds has no nodes of its own here, only its schema. */
const heldSize = (graph: GraphSet) => graph.nodes.length + (graph.truncated?.limit ?? 0);

/** Whether the queries answered, but without a row, a document, a node or a span. */
export function isEmptyResult(facts: Facts): boolean {
  return (
    facts.known &&
    facts.frames.every((f) => f.rows === 0) &&
    facts.documents.every(({ documents }) => documents.documents.length === 0) &&
    facts.graphs.every(({ graph }) => heldSize(graph) === 0 && !("held" in graph)) &&
    facts.traces.every(({ trace }) => trace.spans.length === 0)
  );
}

/** Rows of all tables, for "from 2,190 rows"; null when the result holds no table. */
export function totalRows(facts: Facts): number | null {
  return facts.frames.length === 0 ? null : facts.frames.reduce((sum, f) => sum + f.rows, 0);
}

/** How many different times a field has, counted up to `most` + 1. */
export function timesUpTo(field: Field, most: number): number {
  const seen = new Set<unknown>();
  for (const value of field.values) {
    if (value === null || value === undefined) continue;
    seen.add(value);
    if (seen.size > most) break;
  }
  return seen.size;
}
