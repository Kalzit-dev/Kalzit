import type {
  Edge,
  Field,
  FieldSchema,
  Frame,
  GraphPath,
  GraphSet,
  Node,
  Span,
} from "../../api/generated/shapes";
import type { DateLocale } from "../../lib/regionalFormat";
import type { FieldConfig } from "../fieldConfig/fieldConfig";
import {
  frameName,
  isNumeric,
  isTimeType,
  nameFrame,
  rowCount,
  timeColumn,
  toNumber,
} from "../frame";
import { type ReducedItem, reduceFrames } from "../reduce";
import type { Reducer } from "../stat/reduce";
import type { PickerResult } from "./facts";

/**
 * The part of a result the live pictures draw (board ChartPicker09, frame 10): taken once per
 * run, shared by every tile, and small, so a tile costs the same for ten rows and for 100,000.
 * Smallest and largest values stay in, since they are what a chart is recognised by.
 */

/** Value fields drawn over all tables. */
export const MAX_SAMPLE_SERIES = 4;
/** Rows of one table kept for lines, points and cells. */
export const MAX_SAMPLE_POINTS = 120;
/** Categories kept for bars and slices: the largest ones. */
export const MAX_SAMPLE_CATEGORIES = 8;
export const MAX_SAMPLE_BARS = 16;
export const MAX_SAMPLE_NODES = 40;
export const MAX_SAMPLE_DOCUMENTS = 200;
/** Rows taken evenly, for pictures of how many values lie where. */
export const MAX_SAMPLE_EVEN = 400;
export const MAX_SAMPLE_SPANS = 12;
/** Fields beside the ones a picture needs; a table of 500 columns copies no more than these. */
const MAX_OTHER_FIELDS = 8;

export interface GraphSample {
  nodes: readonly Node[];
  edges: readonly Edge[];
  /** Edges the node has in the whole graph, by node id. */
  degree: ReadonlyMap<string, number>;
  /** The labels of the whole graph in their order, for the colours. */
  labels: readonly string[];
  paths: readonly GraphPath[];
}

export interface Sample {
  /** Rows in their order, thinned out: lines, points, cells. */
  points: readonly Frame[];
  /**
   * Rows spread evenly: distributions, densities and places, which rows picked for their extremes
   * would bend.
   */
  even: readonly Frame[];
  /** Few rows: the largest categories in their order, or bars spread over the time. */
  bars: readonly Frame[];
  documents: readonly unknown[];
  /** The field paths of the first document set. */
  schema: readonly FieldSchema[];
  graph: GraphSample | null;
  spans: readonly Span[];
  /** One value per value field, from every row, so a number shown is the panel's. */
  reduced: (reducer: Reducer) => readonly ReducedItem[];
  range: { from: number; to: number };
  dateLocale: DateLocale;
  timeZone: string | null;
}

export interface SampleContext {
  range: { from: number; to: number };
  config: FieldConfig;
  dateLocale: DateLocale;
  timeZone: string | null;
}

/** `count` rows spread evenly, the first and the last among them. */
function spread(rows: number, count: number): number[] {
  if (rows <= count) return Array.from({ length: rows }, (_, i) => i);
  return Array.from({ length: count }, (_, i) => Math.round((i * (rows - 1)) / (count - 1)));
}

/**
 * At most `MAX_SAMPLE_POINTS` rows for a table's lines: of every section of the table the rows
 * with the smallest and the largest value of each field, with the first and the last row. All
 * fields keep the same rows, so the series still share their times.
 */
export function extremeRows(rows: number, fields: readonly Field[]): number[] {
  if (rows <= MAX_SAMPLE_POINTS || fields.length === 0) return spread(rows, MAX_SAMPLE_POINTS);
  const sections = Math.floor((MAX_SAMPLE_POINTS - 2) / (2 * fields.length));
  const kept = new Set([0, rows - 1]);
  for (const { values } of fields) {
    for (let section = 0; section < sections; section++) {
      const end = Math.floor(((section + 1) * rows) / sections);
      let low = -1;
      let high = -1;
      let min = Number.POSITIVE_INFINITY;
      let max = Number.NEGATIVE_INFINITY;
      for (let row = Math.floor((section * rows) / sections); row < end; row++) {
        const raw = values[row];
        const value = typeof raw === "number" ? raw : (toNumber(raw) ?? Number.NaN);
        if (value < min) {
          min = value;
          low = row;
        }
        if (value > max) {
          max = value;
          high = row;
        }
      }
      if (low >= 0) kept.add(low);
      if (high >= 0) kept.add(high);
    }
  }
  return [...kept].sort((a, b) => a - b);
}

function barRows(frame: Frame, rows: number, value: Field | undefined): number[] {
  const text = frame.fields.some((field) => field.type === "string");
  const time = frame.fields.some((field) => isTimeType(field.type));
  if (!text || time || value === undefined) return spread(rows, MAX_SAMPLE_BARS);
  if (rows <= MAX_SAMPLE_CATEGORIES) return spread(rows, rows);
  // The largest, kept in one pass: a table may have a row per customer.
  const top: { row: number; value: number }[] = [];
  for (let row = 0; row < rows; row++) {
    const at = toNumber(value.values[row]) ?? Number.NEGATIVE_INFINITY;
    if (top.length < MAX_SAMPLE_CATEGORIES || at > (top.at(-1)?.value ?? at)) {
      const place = top.findIndex((one) => at > one.value);
      top.splice(place === -1 ? top.length : place, 0, { row, value: at });
      top.length = Math.min(top.length, MAX_SAMPLE_CATEGORIES);
    }
  }
  return top.map((one) => one.row).sort((a, b) => a - b);
}

/** At most `count` rows of every frame, evenly spread, for a picture that needs few of them. */
export function thinned(frames: readonly Frame[], count: number): Frame[] {
  return frames.map((frame) => take(frame, frame.fields, spread(rowCount(frame), count)));
}

function take(frame: Frame, fields: readonly Field[], rows: readonly number[]): Frame {
  const picked: Frame = {
    fields: fields.map((field) => ({ ...field, values: rows.map((row) => field.values[row]) })),
  };
  const name = frameName(frame);
  if (name !== undefined) nameFrame(picked, name);
  return picked;
}

/** The fields a picture reads: the time, the drawn numbers, and the first others in their place. */
function keptFields(frame: Frame, numbers: ReadonlySet<Field>): Field[] {
  let others = 0;
  const time = timeColumn(frame);
  return frame.fields.filter((field) => {
    if (isNumeric(field.type)) return numbers.has(field);
    if (field === time) return true;
    others += 1;
    return others <= MAX_OTHER_FIELDS;
  });
}

function graphSample({ nodes, edges, schema, paths = [] }: GraphSet): GraphSample | null {
  if (nodes.length === 0) return null;
  const degree = new Map<string, number>();
  for (const { from, to } of edges) {
    degree.set(from, (degree.get(from) ?? 0) + 1);
    if (to !== from) degree.set(to, (degree.get(to) ?? 0) + 1);
  }
  const shownPaths = paths.slice(0, 3);
  const onPath = new Set(shownPaths.flatMap((path) => path.nodes));
  const rank = (node: Node) =>
    onPath.has(node.id) ? edges.length + 1 : (degree.get(node.id) ?? 0);
  const kept =
    nodes.length <= MAX_SAMPLE_NODES
      ? nodes
      : [...nodes].sort((a, b) => rank(b) - rank(a)).slice(0, MAX_SAMPLE_NODES);
  const ids = new Set(kept.map((node) => node.id));
  return {
    nodes: kept,
    edges: edges.filter((edge) => ids.has(edge.from) && ids.has(edge.to)).slice(0, 80),
    degree,
    labels: schema.labels,
    paths: shownPaths,
  };
}

/** The root, the errors and then the longest spans of the first trace, in their order. */
function spanSample(spans: readonly Span[]): Span[] {
  const first = spans[0]?.traceId;
  const own = spans.filter((span) => span.traceId === first);
  const ids = new Set(own.map((span) => span.spanId));
  const rank = (span: Span) =>
    span.parentSpanId === undefined || !ids.has(span.parentSpanId)
      ? 2
      : span.status === "error"
        ? 1
        : 0;
  return own
    .sort((a, b) => rank(b) - rank(a) || b.duration - a.duration)
    .slice(0, MAX_SAMPLE_SPANS)
    .sort((a, b) => a.start - b.start || b.duration - a.duration);
}

export function sampleOf(result: PickerResult, context: SampleContext): Sample {
  const { range, config, dateLocale, timeZone } = context;
  let left = MAX_SAMPLE_SERIES;
  const points: Frame[] = [];
  const even: Frame[] = [];
  const bars: Frame[] = [];
  /** The drawn value fields and the time with all their rows, for the numbers. */
  const whole: Frame[] = [];
  for (const { frame } of result.frames) {
    const numbers = frame.fields.filter((field) => isNumeric(field.type)).slice(0, left);
    if (numbers.length === 0 && points.length > 0) continue;
    left -= numbers.length;
    const rows = rowCount(frame);
    const fields = keptFields(frame, new Set(numbers));
    points.push(take(frame, fields, extremeRows(rows, numbers)));
    even.push(take(frame, fields, spread(rows, MAX_SAMPLE_EVEN)));
    bars.push(take(frame, fields, barRows(frame, rows, numbers[0])));
    const time = timeColumn(frame);
    const all: Frame = { fields: fields.filter((f) => isNumeric(f.type) || f === time) };
    const name = frameName(frame);
    if (name !== undefined) nameFrame(all, name);
    whole.push(all);
  }
  const documents = result.documents[0]?.documents;
  const graph = result.graphs.find((g) => g.graph.nodes.length > 0)?.graph;
  const reduced = new Map<Reducer, readonly ReducedItem[]>();
  return {
    points,
    even,
    bars,
    documents: documents?.documents.slice(0, MAX_SAMPLE_DOCUMENTS) ?? [],
    schema: documents?.schema ?? [],
    graph: graph === undefined ? null : graphSample(graph),
    spans: spanSample(result.traces.find((t) => t.trace.spans.length > 0)?.trace.spans ?? []),
    reduced: (reducer) => {
      let items = reduced.get(reducer);
      if (items === undefined) {
        items = reduceFrames(whole, config, reducer, dateLocale, timeZone);
        reduced.set(reducer, items);
      }
      return items;
    },
    range,
    dateLocale,
    timeZone,
  };
}
