import type { Field } from "../../api/generated/shapes";
import type { MessageKey } from "../../i18n/i18n";
import { toNumber } from "../frame";
import { frameHasPlaces, graphHasPlaces } from "../map/suggest";
import { looksLikeTrend, looksLikeXY } from "../xy/suggest";
import { type Facts, type FrameFacts, timesUpTo } from "./facts";

/**
 * The suggestions: rules over the shape, the fields and the counts of the result, in this order
 * (board ChartPicker09, frame 5). No model and no network; the same result gives the same
 * suggestions. A suggestion never changes the query or adds a step.
 */

export const MAX_SUGGESTIONS = 6;
/** Up to this many points in time read better as bars than as a line. */
const FEW_TIMES = 30;
/** More series than this are too many lines; density shows them. */
const MANY_SERIES = 20;
const FEW_CATEGORIES = 12;

export interface Suggestion {
  type: string;
  /** Half a sentence: what in the result speaks for it. */
  why: MessageKey;
  /** The number the reason names. */
  count?: number;
  /** The query it draws, named where several queries answered in different shapes. */
  refId?: string;
}

type Rule = Omit<Suggestion, "refId">;
type Why = Extract<MessageKey, `picker.why.${string}`> extends `picker.why.${infer W}` ? W : never;

/** One rule's answer; `count` goes into its reason. */
const say = (type: string, why: Why, count?: number): Rule => ({
  type,
  why: `picker.why.${why}`,
  ...(count === undefined ? {} : { count }),
});

const TABLE = say("table", "table");

function positive({ values }: Field): boolean {
  return values.every((value) => (toNumber(value) ?? 0) >= 0);
}

function forFrame(frame: FrameFacts, facts: Facts): Rule[] {
  const { time, numbers, texts, bools, rows } = frame;
  const [value] = numbers;
  if (frame.traceList) return [say("trace", "traceList"), TABLE];
  if (rows === 0) return [TABLE];
  const places = frameHasPlaces(frame.frame) ? [say("map", "places")] : [];
  if (time !== undefined && value !== undefined) {
    const series = facts.frames.reduce(
      (sum, f) => sum + (f.time === undefined ? 0 : f.numbers.length),
      0,
    );
    const lines = say("timeseries", "time", series);
    const rest = [...places, say("stat", "last"), TABLE];
    if (timesUpTo(time, FEW_TIMES) <= FEW_TIMES) return [say("bar", "fewTimes"), lines, ...rest];
    return series > MANY_SERIES
      ? [lines, say("heatmap", "manySeries", series), ...rest]
      : [lines, ...rest];
  }
  if (time !== undefined && texts.length + bools.length > 0) {
    return [say("state-timeline", "states"), say("status-history", "states"), TABLE];
  }
  if (rows === 1 && value !== undefined) {
    return [...["stat", "gauge", "bargauge"].map((type) => say(type, "oneValue")), TABLE];
  }
  const bar = say("bar", "categories", rows);
  if (texts.length === 1 && numbers.length === 1 && value !== undefined) {
    if (rows > FEW_CATEGORIES) return [...places, TABLE, bar];
    return [
      ...places,
      bar,
      ...(positive(value) ? [say("piechart", "shares")] : []),
      say("bargauge", "categories", rows),
      TABLE,
    ];
  }
  if (texts.length === 2 && numbers.length === 1) return [...places, bar, TABLE];
  if (looksLikeXY(frame.frame)) {
    return [
      ...places,
      ...(looksLikeTrend(frame.frame) ? [say("trend", "ascending")] : []),
      say("xy", "numbers", numbers.length),
      say("histogram", "spread"),
      TABLE,
    ];
  }
  return [...places, TABLE];
}

function forGraph({ graph }: Facts["graphs"][number]): Rule[] {
  const count = graph.nodes.length;
  const held = "held" in graph;
  const network =
    held || count === 0 ? say("network", "graph") : say("network", "nodes", count);
  const paths = graph.paths?.length ?? 0;
  if (paths > 0) return [say("path", "paths", paths), network];
  return [
    network,
    ...(!held && acyclic(graph) ? [say("hierarchy", "acyclic")] : []),
    ...(graphHasPlaces(graph) ? [say("map", "places")] : []),
  ];
}

/** Whether every edge can point down: nodes without an open incoming edge are taken off in turn. */
export function acyclic({
  nodes,
  edges,
}: {
  nodes: readonly { id: string }[];
  edges: readonly { from: string; to: string }[];
}): boolean {
  if (edges.length === 0) return false;
  const open = new Map(nodes.map((node) => [node.id, 0]));
  const next = new Map<string, string[]>();
  for (const { from, to } of edges) {
    if (!open.has(from) || !open.has(to)) continue;
    open.set(to, (open.get(to) ?? 0) + 1);
    const list = next.get(from);
    if (list === undefined) next.set(from, [to]);
    else list.push(to);
  }
  const free = [...open].filter(([, count]) => count === 0).map(([id]) => id);
  let taken = 0;
  for (let id = free.pop(); id !== undefined; id = free.pop()) {
    taken += 1;
    for (const to of next.get(id) ?? []) {
      const count = (open.get(to) ?? 1) - 1;
      open.set(to, count);
      if (count === 0) free.push(to);
    }
  }
  return taken === open.size;
}

function forDocuments({ documents }: Facts["documents"][number]): Rule[] {
  const names = documents.schema.map((field) => field.path.toLowerCase());
  const has = (...words: string[]) => names.some((name) => words.some((w) => name.endsWith(w)));
  const placed = has("coordinates") || (has("lat", "latitude") && has("lon", "lng", "longitude"));
  return [
    say("documents", "documents", documents.documents.length),
    say("schema", "schema", documents.schema.length),
    say("distribution", "distribution"),
    ...(placed ? [say("map", "places")] : []),
  ];
}

/** At most six suggestions, the best first; queries of different shapes take turns. */
export function suggestionsFor(facts: Facts): Suggestion[] {
  const lists: { refId: string; rules: Rule[] }[] = [
    ...facts.traces.map(({ name }) => ({
      refId: name,
      rules: [say("trace", "trace")],
    })),
    ...facts.graphs.map((graph) => ({ refId: graph.name, rules: forGraph(graph) })),
    ...facts.documents.map((set) => ({ refId: set.name, rules: forDocuments(set) })),
    ...facts.frames.map((frame) => ({ refId: frame.refId, rules: forFrame(frame, facts) })),
  ];
  const mixed = facts.shapes.length > 1;
  const out: Suggestion[] = [];
  const seen = new Set<string>();
  const longest = Math.max(0, ...lists.map(({ rules }) => rules.length));
  for (let place = 0; place < longest; place++) {
    for (const { refId, rules } of lists) {
      const rule = rules[place];
      if (rule === undefined || seen.has(rule.type)) continue;
      seen.add(rule.type);
      out.push(mixed ? { ...rule, refId } : rule);
    }
  }
  return out.slice(0, MAX_SUGGESTIONS);
}
