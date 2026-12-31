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
  params?: Record<string, string | number>;
  /** The query it draws, named where several queries answered in different shapes. */
  refId?: string;
}

type Rule = Omit<Suggestion, "refId">;

const TABLE: Rule = { type: "table", why: "picker.why.table" };

function positive({ values }: Field): boolean {
  return values.every((value) => (toNumber(value) ?? 0) >= 0);
}

function forFrame(frame: FrameFacts, facts: Facts): Rule[] {
  const { time, numbers, texts, bools, rows } = frame;
  if (frame.traceList) return [{ type: "trace", why: "picker.why.traceList" }, TABLE];
  if (rows === 0) return [TABLE];
  const places: Rule[] = frameHasPlaces(frame.frame)
    ? [{ type: "map", why: "picker.why.places" }]
    : [];
  if (time !== undefined && numbers.length > 0) {
    const series = facts.frames.reduce(
      (sum, f) => sum + (f.time === undefined ? 0 : f.numbers.length),
      0,
    );
    const lines: Rule = { type: "timeseries", why: "picker.why.time", params: { count: series } };
    const last: Rule = { type: "stat", why: "picker.why.last" };
    if (timesUpTo(time, FEW_TIMES) <= FEW_TIMES) {
      return [
        { type: "bar", why: "picker.why.fewTimes" },
        lines,
        ...places,
        last,
        { ...TABLE, params: { count: rows } },
      ];
    }
    return [
      lines,
      ...(series > MANY_SERIES
        ? [{ type: "heatmap", why: "picker.why.manySeries", params: { count: series } } as const]
        : []),
      ...places,
      last,
      { ...TABLE, params: { count: rows } },
    ];
  }
  if (time !== undefined && texts.length + bools.length > 0) {
    return [
      { type: "state-timeline", why: "picker.why.states" },
      { type: "status-history", why: "picker.why.states" },
      TABLE,
    ];
  }
  if (rows === 1 && numbers.length > 0) {
    return [
      { type: "stat", why: "picker.why.oneValue" },
      { type: "gauge", why: "picker.why.oneValue" },
      { type: "bargauge", why: "picker.why.oneValue" },
      TABLE,
    ];
  }
  const [value] = numbers;
  if (texts.length === 1 && numbers.length === 1 && value !== undefined) {
    if (rows > FEW_CATEGORIES) {
      return [
        ...places,
        TABLE,
        { type: "bar", why: "picker.why.categories", params: { count: rows } },
      ];
    }
    const categories = { why: "picker.why.categories", params: { count: rows } } as const;
    return [
      ...places,
      { type: "bar", ...categories },
      ...(positive(value) ? [{ type: "piechart", why: "picker.why.shares" } as const] : []),
      { type: "bargauge", ...categories },
      TABLE,
    ];
  }
  if (texts.length === 2 && numbers.length === 1) {
    return [
      ...places,
      { type: "bar", why: "picker.why.categories", params: { count: rows } },
      TABLE,
    ];
  }
  if (looksLikeXY(frame.frame)) {
    return [
      ...places,
      ...(looksLikeTrend(frame.frame)
        ? [{ type: "trend", why: "picker.why.ascending" } as const]
        : []),
      { type: "xy", why: "picker.why.numbers", params: { count: numbers.length } },
      { type: "histogram", why: "picker.why.spread" },
      TABLE,
    ];
  }
  return [...places, TABLE];
}

function forGraph({ graph }: Facts["graphs"][number]): Rule[] {
  const count = graph.nodes.length;
  const held = "held" in graph;
  const network: Rule =
    held || count === 0
      ? { type: "network", why: "picker.why.graph" }
      : { type: "network", why: "picker.why.nodes", params: { count } };
  const paths = graph.paths?.length ?? 0;
  if (paths > 0)
    return [{ type: "path", why: "picker.why.paths", params: { count: paths } }, network];
  return [
    network,
    ...(!held && acyclic(graph) ? [{ type: "hierarchy", why: "picker.why.acyclic" } as const] : []),
    ...(graphHasPlaces(graph) ? [{ type: "map", why: "picker.why.places" } as const] : []),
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
    {
      type: "documents",
      why: "picker.why.documents",
      params: { count: documents.documents.length },
    },
    { type: "schema", why: "picker.why.schema", params: { count: documents.schema.length } },
    { type: "distribution", why: "picker.why.distribution" },
    ...(placed ? [{ type: "map", why: "picker.why.places" } as const] : []),
  ];
}

/** At most six suggestions, the best first; queries of different shapes take turns. */
export function suggestionsFor(facts: Facts): Suggestion[] {
  const lists: { refId: string; rules: Rule[] }[] = [
    ...facts.traces.map(({ name }) => ({
      refId: name,
      rules: [{ type: "trace", why: "picker.why.trace" }] as Rule[],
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
