import type { DocumentSet, Frame, GraphSet } from "../../../api/generated/shapes";
import { sampleSchema } from "../../../documents/schema";
import { generateGraph } from "../../graph/test/generate";
import { checkoutTrace } from "../../trace/test/fixture";
import { factsOf, type PickerResult } from "../facts";

/** Results of every shape for the tests of the chart picker. */

const DAY = 86_400_000;
export const START = Date.UTC(2026, 11, 1);

export function result(part: Partial<PickerResult>): PickerResult {
  return { frames: [], documents: [], graphs: [], traces: [], ...part };
}

export const frames = (...list: Frame[]) =>
  result({ frames: list.map((frame, i) => ({ name: "ABC"[i] ?? "A", frame })) });

/** `rows` days with `series` number fields. */
export function timed(rows: number, series = 1, step = DAY): Frame {
  return {
    fields: [
      {
        name: "day",
        type: "time",
        values: Array.from({ length: rows }, (_, i) => START + i * step),
      },
      ...Array.from({ length: series }, (_, s) => ({
        name: `value ${s + 1}`,
        type: "number" as const,
        values: Array.from({ length: rows }, (_, i) => Math.sin(i / 9 + s) * 40 + 50),
      })),
    ],
  };
}

export const STATES: Frame = {
  fields: [
    { name: "at", type: "time", values: [START, START + DAY, START + 2 * DAY] },
    { name: "state", type: "string", values: ["ok", "down", "ok"] },
  ],
};

export const CATEGORIES: Frame = {
  fields: [
    { name: "region", type: "string", values: ["Nord", "Süd", "Ost"] },
    { name: "amount", type: "number", values: [30, 20, 10] },
  ],
};

export const WORDS: Frame = {
  fields: [{ name: "city", type: "string", values: ["Ulm", "Bonn", "Ulm"] }],
};

export const TEXT_TIMES: Frame = {
  fields: [
    { name: "day", type: "string", values: ["2026-12-01", "2026-12-02"] },
    { name: "amount", type: "number", values: [1, 2] },
  ],
};

export const RISING: Frame = {
  fields: [
    { name: "age", type: "number", values: [1, 2, 3, 4] },
    { name: "weight", type: "number", values: [5, 7, 6, 9] },
  ],
};

export const FALLING: Frame = {
  fields: [
    { name: "a", type: "number", values: [3, 1, 2] },
    { name: "b", type: "number", values: [9, 4, 6] },
  ],
};

export const ONE: Frame = { fields: [{ name: "total", type: "number", values: [42] }] };

export const PLACES: Frame = {
  fields: [
    { name: "lat", type: "number", values: [48.1, 52.5] },
    { name: "lon", type: "number", values: [11.6, 13.4] },
  ],
};

export const EMPTY: Frame = {
  fields: [
    { name: "day", type: "time", values: [] },
    { name: "amount", type: "number", values: [] },
  ],
};

const DOCUMENTS = [
  { _id: "1", name: "Pumpe", price: 12, maker: { city: "Ulm" } },
  { _id: "2", name: "Ventil", price: 7, maker: { city: "Bonn" } },
];
export const DOCUMENT_SET: DocumentSet = {
  documents: DOCUMENTS,
  schema: sampleSchema(DOCUMENTS),
  notices: [],
};

const documentsOf = (documents: Record<string, unknown>[]): DocumentSet => ({
  documents,
  schema: sampleSchema(documents),
  notices: [],
});

/** Documents with a time and a number of their own. */
const ORDERS = documentsOf([
  { at: { $type: "date", value: "2026-12-01T08:00:00Z" }, amount: 3 },
  { at: { $type: "date", value: "2026-12-02T08:00:00Z" }, amount: 5 },
]);

const CITIES = documentsOf([
  { name: "Ulm", location: { type: "Point", coordinates: [9.99, 48.4] } },
  { name: "Bonn", location: { type: "Point", coordinates: [7.1, 50.73] } },
]);

/** Falls, and has a value twice: sorted it still does not ascend strictly. */
const FALLING_TWICE: Frame = {
  fields: [
    { name: "a", type: "number", values: [3, 1, 1] },
    { name: "b", type: "number", values: [9, 4, 4] },
  ],
};

const TWICE: Frame = {
  fields: [
    { name: "a", type: "number", values: [1, 1, 2] },
    { name: "b", type: "number", values: [9, 4, 4] },
  ],
};

export const GRAPH: GraphSet = generateGraph(120, 200);

export const TREE: GraphSet = {
  nodes: ["a", "b", "c", "d"].map((id) => ({ id, labels: ["Part"], properties: { name: id } })),
  edges: [
    ["a", "b"],
    ["a", "c"],
    ["b", "d"],
  ].map(([from, to]) => ({
    id: `${from}${to}`,
    from: from ?? "",
    to: to ?? "",
    type: "HAS",
    properties: {},
  })),
  schema: { labels: ["Part"], edgeTypes: ["HAS"], propertyKeys: { Part: ["name"] } },
};

export const PATHS: GraphSet = {
  ...TREE,
  paths: [{ nodes: ["a", "b", "d"], edges: ["ab", "bd"] }],
};

export const RESULTS = {
  time: frames(timed(90, 3)),
  states: frames(STATES),
  categories: frames(CATEGORIES),
  words: frames(WORDS),
  textTimes: frames(TEXT_TIMES),
  rising: frames(RISING),
  falling: frames(FALLING),
  fallingTwice: frames(FALLING_TWICE),
  twice: frames(TWICE),
  one: frames(ONE),
  places: frames(PLACES),
  empty: frames(EMPTY),
  documents: result({ documents: [{ name: "A", documents: DOCUMENT_SET }] }),
  orders: result({ documents: [{ name: "A", documents: ORDERS }] }),
  cities: result({ documents: [{ name: "A", documents: CITIES }] }),
  graph: result({ graphs: [{ name: "A", graph: GRAPH }] }),
  tree: result({ graphs: [{ name: "A", graph: TREE }] }),
  paths: result({ graphs: [{ name: "A", graph: PATHS }] }),
  trace: result({ traces: [{ name: "A", trace: checkoutTrace() }] }),
  mixed: result({
    frames: [{ name: "A", frame: timed(90) }],
    graphs: [{ name: "B", graph: TREE }],
  }),
} as const;

export const factsFor = (name: keyof typeof RESULTS) => factsOf(RESULTS[name], []);
