import { isRecord } from "../../../api/client";
import type {
  Edge,
  Field,
  FieldType,
  Node,
  QueryResult,
  Span,
} from "../../../api/generated/shapes";
import { isNumeric, timeField, valueFields } from "../../../panels/frame";

/**
 * What a chat keeps of a result (docs/api/ai.md, "Chat"): its shape and its rows, as they went to
 * the model. Here it becomes the query result every panel draws.
 */

const FIELD_TYPES: ReadonlySet<string> = new Set<FieldType>([
  "time",
  "number",
  "int64",
  "string",
  "bool",
  "json",
  "decimal",
  "date",
]);

const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const text = (value: unknown): string => (typeof value === "string" ? value : "");
const texts = (value: unknown): string[] =>
  list(value).filter((one): one is string => typeof one === "string");

/** A chat from before the types were kept: numbers are numbers, all else is text. */
function typeOf(field: Record<string, unknown>, values: readonly unknown[]): FieldType {
  if (typeof field.type === "string" && FIELD_TYPES.has(field.type)) {
    return field.type as FieldType;
  }
  const some = values.filter((value) => value !== null);
  return some.length > 0 && some.every((value) => typeof value === "number") ? "number" : "string";
}

function fieldOf(field: Record<string, unknown>): Field {
  const values = list(field.values);
  const type = typeOf(field, values);
  // A value left out for the model is a word in a column of numbers: the column is text then.
  const mixed = isNumeric(type) && values.some((value) => Number.isNaN(Number(value ?? 0)));
  return { name: text(field.name), type: mixed ? "string" : type, values };
}

function graphOf(data: Record<string, unknown>): QueryResult {
  const nodes: Node[] = list(data.nodes)
    .filter(isRecord)
    .map((node) => ({
      id: text(node.id),
      labels: texts(node.labels),
      properties: isRecord(node.properties) ? node.properties : {},
    }));
  const edges: Edge[] = list(data.edges)
    .filter(isRecord)
    .map((edge) => ({
      id: text(edge.id),
      type: text(edge.type),
      from: text(edge.from),
      to: text(edge.to),
      properties: isRecord(edge.properties) ? edge.properties : {},
    }));
  const propertyKeys: Record<string, string[]> = {};
  const note = (name: string, properties: Record<string, unknown>) => {
    propertyKeys[name] = [...new Set([...(propertyKeys[name] ?? []), ...Object.keys(properties)])];
  };
  for (const node of nodes) for (const label of node.labels) note(label, node.properties);
  for (const edge of edges) note(edge.type, edge.properties);
  return {
    shape: "graph",
    graph: {
      nodes,
      edges,
      schema: {
        labels: [...new Set(nodes.flatMap((node) => node.labels))],
        edgeTypes: [...new Set(edges.map((edge) => edge.type))],
        propertyKeys,
      },
    },
  };
}

function isSpan(value: unknown): boolean {
  return (
    isRecord(value) &&
    typeof value.traceId === "string" &&
    typeof value.spanId === "string" &&
    typeof value.start === "number" &&
    typeof value.duration === "number" &&
    isRecord(value.attributes)
  );
}

/** The result in its native shape; undefined for one this page does not know. */
export function queryResultOf(
  data: Record<string, unknown> | undefined,
  truncated = false,
): QueryResult | undefined {
  switch (data?.shape) {
    case "frame":
      return {
        shape: "frame",
        frame: {
          fields: list(data.fields).filter(isRecord).map(fieldOf),
          meta: { rowsTruncated: truncated, notices: [] },
        },
      };
    case "documents":
      return {
        shape: "documents",
        documents: { documents: list(data.documents), schema: [], notices: [] },
      };
    case "graph":
      return graphOf(data);
    case "trace":
      return {
        shape: "trace",
        // A span whose excluded values took the place of its times cannot be drawn.
        trace: { spans: list(data.spans).filter(isSpan) as Span[] },
      };
    default:
      return undefined;
  }
}

/** Rows, documents, nodes or spans. */
export function sizeOf(result: QueryResult): number {
  switch (result.shape) {
    case "frame":
      return Math.max(0, ...result.frame.fields.map((field) => field.values.length));
    case "documents":
      return result.documents.documents.length;
    case "graph":
      return result.graph.nodes.length;
    case "trace":
      return result.trace.spans.length;
  }
}

/** Whether a frame can be drawn over time: a time field with two moments, and numbers. */
export function overTime(result: QueryResult): boolean {
  if (result.shape !== "frame") {
    return false;
  }
  const moments = new Set(timeField(result.frame)?.values.filter((value) => value !== null));
  return moments.size > 1 && valueFields(result.frame).length > 0;
}

/** Nodes or edges of a graph as rows, for its two tables. */
export function graphRows(nodes: readonly Node[] | readonly Edge[]): Field[] {
  const edges = nodes.some((one) => "from" in one);
  const column = (name: string, type: FieldType, values: unknown[]): Field => ({
    name,
    type,
    values,
  });
  if (edges) {
    const all = nodes as readonly Edge[];
    return [
      column(
        "type",
        "string",
        all.map((edge) => edge.type),
      ),
      column(
        "from",
        "string",
        all.map((edge) => edge.from),
      ),
      column(
        "to",
        "string",
        all.map((edge) => edge.to),
      ),
      column(
        "properties",
        "json",
        all.map((edge) => edge.properties),
      ),
    ];
  }
  const all = nodes as readonly Node[];
  return [
    column(
      "id",
      "string",
      all.map((node) => node.id),
    ),
    column(
      "labels",
      "string",
      all.map((node) => node.labels.join(", ")),
    ),
    column(
      "properties",
      "json",
      all.map((node) => node.properties),
    ),
  ];
}

/** The chart or panel a result opens as: what "Save as panel" stores, and what draws it here. */
export type View = "table" | "timeseries" | "graph" | "nodes" | "edges" | "documents" | "trace";

export function viewsOf(result: QueryResult): readonly View[] {
  switch (result.shape) {
    case "frame":
      return overTime(result) ? ["timeseries", "table"] : ["table"];
    case "documents":
      return ["documents"];
    case "graph":
      return ["graph", "nodes", "edges"];
    case "trace":
      return ["trace"];
  }
}

/** The panel type of a view (panels/registry.ts). */
export const PANEL_TYPES: Record<View, string> = {
  table: "table",
  timeseries: "timeseries",
  graph: "network",
  nodes: "network",
  edges: "network",
  documents: "documents",
  trace: "trace",
};
