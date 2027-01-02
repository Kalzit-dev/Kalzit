import type {
  Edge,
  Field,
  FieldSchema,
  FieldType,
  GraphPath,
  GraphSet,
  Node,
  QueryOutcome,
  QueryResult,
  Span,
} from "../../src/api/generated/shapes";

/**
 * Fixed answers for one panel of every type (ui/src/panels/registry.ts), so the pictures of the
 * widgets need no data source and show the same in every run: nothing here reads the clock or a
 * random number. Each type has an ordinary case, one with many long names, where it reads field
 * options one with a unit and thresholds, and one without any data.
 */

/** The moment the pictures show; all time data lies in the six hours before it. */
export const WIDGETS_NOW = Date.UTC(2025, 5, 18, 9, 30, 0);

export interface WidgetCase {
  /** Panel type id of the registry. */
  type: string;
  /** Stored panel options (the type's own `options`), only what differs from the defaults. */
  options?: Record<string, unknown>;
  /** Stored field options (`fieldConfig`: defaults and overrides). */
  fieldConfig?: Record<string, unknown>;
  /** Stored transformations, if the case needs any (normally none). */
  transformations?: unknown[];
  /** The stored targets' refIds, in order ("A", "B", ...); empty for the text panel. */
  refIds: string[];
  /** Answer per refId: a QueryOutcome. */
  results: Record<string, unknown>;
}

/** What a case is made from: its options and the answer of its one query (none for text). */
interface Sample {
  options?: Record<string, unknown>;
  fieldConfig?: Record<string, unknown>;
  result?: QueryResult;
}

interface Samples {
  typical: () => Sample;
  crowded: () => Sample;
  withUnits?: () => Sample;
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const START = WIDGETS_NOW - 6 * HOUR;
/** Every five minutes over the six hours, both ends included. */
const POINTS = 73;
const TIMES = every(5 * MINUTE);

const REGIONS = ["Nord", "Ost", "Süd", "West"];
const CUSTOMERS = ["Ana Berg", "Ben Kraus", "Clara Wendt", "David Ohm"];
const PRODUCTS: readonly (readonly [name: string, price: number])[] = [
  ["Schreibtischlampe", 39.9],
  ["Monitorarm", 89],
  ["Bürostuhl", 249],
  ["Kabelkanal", 12.5],
];

/** Names far longer than a legend, an axis or a column has room for. */
const LONG_NAMES = [
  "Rechenzentrum Frankfurt am Main, Halle 3, Reihe B (Kaltgang)",
  "Rechenzentrum Frankfurt am Main, Halle 3, Reihe C (Warmgang)",
  "Rechenzentrum Berlin-Marienfelde, Halle 1, Reihe A (Kaltgang)",
  "Rechenzentrum Berlin-Marienfelde, Halle 2, Reihe F (Netzersatzanlage)",
  "Rechenzentrum München-Unterföhring, Halle 4, Reihe D (Kaltgang)",
  "Rechenzentrum Hamburg-Hammerbrook, Halle 1, Reihe B (Speichersysteme)",
  "Rechenzentrum Düsseldorf-Lichtenbroich, Halle 2, Reihe E (Warmgang)",
  "Außenstelle Garmisch-Partenkirchen, Technikraum im Untergeschoss",
  "Außenstelle Villingen-Schwenningen, Verteilerraum 2. Obergeschoss",
  "Ausweichstandort Nürnberg-Langwasser, Halle 1, Reihe A (Archivsysteme)",
  "Ausweichstandort Leipzig-Plagwitz, Halle 5, Reihe G (Testumgebung)",
  "Übergabepunkt Bremen-Überseestadt, Außenschrank an der Laderampe",
];

/** The entry at `index`, starting over at the end of the list. */
function pick<T>(list: readonly T[], index: number): T {
  return list[index % list.length] as T;
}

function range<T>(length: number, make: (index: number) => T): T[] {
  return Array.from({ length }, (_, index) => make(index));
}

function round(value: number, digits = 1): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

/** The moments from START to WIDGETS_NOW, `step` ms apart, both ends included. */
function every(step: number): number[] {
  return range(Math.floor((WIDGETS_NOW - START) / step) + 1, (i) => START + i * step);
}

/** A number from -0.5 to 0.5 that looks random and is the same for the same arguments. */
function jitter(index: number, seed: number): number {
  const mixed = index ** 3 * 31 + index ** 2 * 17 + (index + 3) * (seed + 1) * 7919;
  return (mixed % 1009) / 1009 - 0.5;
}

/** A curve over the six hours: a slow wave, a faster small one and a little unrest. */
function curve(base: number, swing: number, seed: number, digits = 1, points = POINTS): number[] {
  return range(points, (i) => {
    const angle = (i / (points - 1)) * 2 * Math.PI;
    const wave = Math.sin(angle + seed * 0.9) + 0.3 * Math.sin(angle * 3.7 + seed * 1.7);
    return round(base + swing * (wave + 0.35 * jitter(i, seed)), digits);
  });
}

/** `count` values that gather around `middle`, as measured times do. */
function gathered(count: number, middle: number, spread: number, seed: number): number[] {
  return range(count, (i) => {
    const sum = jitter(i, seed) + jitter(i, seed + 5) + jitter(i, seed + 11);
    return round(middle + spread * sum);
  });
}

function field(name: string, type: FieldType, values: unknown[]): Field {
  return { name, type, values };
}

function frame(...fields: Field[]): QueryResult {
  return { shape: "frame", frame: { fields, meta: { rowsTruncated: false, notices: [] } } };
}

function overTime(...fields: Field[]): QueryResult {
  return frame(field("Zeit", "time", TIMES), ...fields);
}

/** Thresholds with a base step and one step per further value. */
function thresholds(base: string, ...steps: [value: number, tone: string][]) {
  return {
    mode: "absolute",
    steps: [{ value: null, tone: base }, ...steps.map(([value, tone]) => ({ value, tone }))],
  };
}

/** Percent from 0 to 100, warning from 70 and critical from 90 on. */
const PERCENT = {
  unit: "percent",
  min: 0,
  max: 100,
  thresholds: thresholds("ok", [70, "warn"], [90, "critical"]),
};

// Frames

function salesByMonth(): QueryResult {
  return frame(
    field("Monat", "string", ["Januar", "Februar", "März", "April", "Mai", "Juni"]),
    field("Umsatz 2024", "number", [31_200, 28_900, 35_400, 38_100, 36_700, 41_300]),
    field("Umsatz 2025", "number", [34_800, 33_100, 39_600, 37_200, 43_900, 47_500]),
  );
}

function salesByRegion(): QueryResult {
  return frame(
    field("Region", "string", ["Nord", "Ost", "Süd", "West", "Ausland"]),
    field("Umsatz", "number", [48_200, 31_700, 56_900, 39_400, 18_600]),
  );
}

/** One row per long name with one value each, largest first. */
function longCategories(): QueryResult {
  return frame(
    field("Standort", "string", LONG_NAMES),
    field(
      "Leistungsaufnahme",
      "number",
      LONG_NAMES.map((_, i) => round(96 - i * 6.4 + 5 * jitter(i, 2))),
    ),
  );
}

function orderTable(): QueryResult {
  return frame(
    field(
      "Bestellung",
      "string",
      range(12, (i) => `A-2025-${1040 + i}`),
    ),
    field(
      "Region",
      "string",
      range(12, (i) => pick(REGIONS, i)),
    ),
    field(
      "Eingang",
      "time",
      range(12, (i) => WIDGETS_NOW - (12 + i * 27) * MINUTE),
    ),
    field(
      "Betrag",
      "number",
      range(12, (i) => round(pick(PRODUCTS, i)[1] * ((i % 3) + 1), 2)),
    ),
    field(
      "Bezahlt",
      "bool",
      range(12, (i) => i % 4 !== 0),
    ),
  );
}

/** Twelve columns and forty rows, with names that do not fit their column. */
function wideTable(): QueryResult {
  const column = (name: string, type: FieldType, value: (row: number) => unknown) =>
    field(name, type, range(40, value));
  return frame(
    column("Standort und Aufstellungsort", "string", (i) => pick(LONG_NAMES, i)),
    column("Inventarnummer", "string", (i) => `INV-2025-${String(48_110 + i * 7)}`),
    column("Verantwortliche Person", "string", (i) => pick(CUSTOMERS, i)),
    column("Letzte Meldung", "time", (i) => WIDGETS_NOW - (i * 8 + 1) * MINUTE),
    column("Inbetriebnahme", "date", (i) => Date.UTC(2021, i % 12, (i % 27) + 1)),
    column("Auslastung Prozessor (%)", "number", (i) => round(52 + 70 * jitter(i, 1))),
    column("Auslastung Arbeitsspeicher (%)", "number", (i) => round(61 + 60 * jitter(i, 2))),
    column("Gesendete Datenmenge (Byte)", "int64", (i) => String(9_007_199_254_740 + i * 81_517)),
    column("Leistungsaufnahme (kW)", "number", (i) => round(7.4 + 5 * jitter(i, 3), 2)),
    column("Wartungskosten im laufenden Jahr", "decimal", (i) =>
      (1240 + 1800 * (jitter(i, 4) + 0.5)).toFixed(2),
    ),
    column("Redundant angebunden", "bool", (i) => i % 5 !== 2),
    column("Bemerkung der letzten Begehung", "string", (i) =>
      i % 3 === 0 ? "Filtermatte getauscht, nächste Prüfung in sechs Monaten vorgesehen" : null,
    ),
  );
}

function serverTable(): QueryResult {
  const load = [42.5, 71.2, 93.8, 18.4, 66.1, 88.9, 95.3, 54.7, 73.6, 31.9];
  return frame(
    field(
      "Server",
      "string",
      load.map((_, i) => `app-${String(i + 1).padStart(2, "0")}`),
    ),
    field("Auslastung", "number", load),
    field(
      "Speicher",
      "number",
      load.map((value) => round(value * 0.8 + 9)),
    ),
    field(
      "Datenmenge",
      "number",
      load.map((value, i) => Math.round(value * 73_400_320 * (i + 1))),
    ),
    field(
      "Antwortzeit",
      "number",
      load.map((value) => round(value * 4.2)),
    ),
  );
}

/** Two groups of points: larger orders take longer, in one region more than in the other. */
function ordersXY(): QueryResult {
  const value = range(60, (i) => round(40 + i * 7.5 + 60 * jitter(i, 1), 2));
  return frame(
    field(
      "Region",
      "string",
      range(60, (i) => (i % 2 === 0 ? "Region Nord" : "Region Süd")),
    ),
    field("Bestellwert", "number", value),
    field(
      "Bearbeitungszeit",
      "number",
      value.map((v, i) => round(120 + v * (i % 2 === 0 ? 0.55 : 0.95) + 110 * jitter(i, 4))),
    ),
  );
}

function sitesXY(): QueryResult {
  const sites = LONG_NAMES.slice(0, 10);
  const load = range(160, (i) => round(15 + (i % 16) * 5 + 8 * jitter(i, 2)));
  return frame(
    field(
      "Standort",
      "string",
      range(160, (i) => sites[Math.floor(i / 16)] as string),
    ),
    field("Auslastung der Kühlung in Prozent der Nennleistung", "number", load),
    field(
      "Mittlere Zulufttemperatur über alle Reihen",
      "number",
      load.map((v, i) => round(17 + v * 0.06 + Math.floor(i / 16) * 0.8 + 2 * jitter(i, 6))),
    ),
  );
}

const SPEEDS = range(41, (i) => 1000 + i * 125);

/** A motor's torque and power over its speed, which ascends. */
function motorTrend(): QueryResult {
  const torque = SPEEDS.map((rpm) => round(210 - ((rpm - 3400) / 230) ** 2 * 0.8));
  return frame(
    field("Drehzahl", "number", SPEEDS),
    field("Drehmoment", "number", torque),
    field(
      "Leistung",
      "number",
      torque.map((nm, i) => round((nm * (SPEEDS[i] as number)) / 9549)),
    ),
  );
}

function sitesTrend(): QueryResult {
  return frame(
    field(
      "Außentemperatur",
      "number",
      SPEEDS.map((_, i) => i - 5),
    ),
    ...LONG_NAMES.slice(0, 8).map((name, n) =>
      field(
        name,
        "number",
        SPEEDS.map((_, i) => round(14 + n * 5 + (i / 8) ** 2 * (0.6 + n * 0.12) + jitter(i, n))),
      ),
    ),
  );
}

/** Response times of twelve servers; every one gives a value per five minutes. */
function responseTimes(): QueryResult {
  return overTime(
    ...range(12, (n) =>
      field(`app-${String(n + 1).padStart(2, "0")}`, "number", curve(180 + (n % 4) * 14, 46, n)),
    ),
  );
}

function longSeries(count: number): Field[] {
  return LONG_NAMES.slice(0, count).map((name, n) =>
    field(name, "number", curve(24 + n * 5.5, 4 + (n % 3), n)),
  );
}

const STATES: Record<string, string> = { o: "ok", w: "warning", d: "down" };

/** States from a short text: "o30 w6 d4" is thirty times ok, six times warning, four times down. */
function states(text: string): string[] {
  return text
    .split(" ")
    .flatMap((run) => range(Number(run.slice(1)), () => STATES[run.charAt(0)] as string));
}

function serviceStates(): QueryResult {
  return overTime(
    field("Webshop", "string", states("o30 w6 d4 o33")),
    field("Zahlung", "string", states("o12 w9 o52")),
    field("Lager", "string", states("o44 d8 w5 o16")),
  );
}

/** One check every quarter of an hour. */
const CHECKS = every(15 * MINUTE);

function checkStates(): QueryResult {
  return frame(
    field("Zeit", "time", CHECKS),
    field("Webshop", "string", states("o9 w3 o8 d2 o3")),
    field("Zahlung", "string", states("o16 w2 o7")),
    field("Lager", "string", states("o4 d3 w2 o16")),
  );
}

/** Ten rows whose states change every `hold` points. */
function longStates(times: number[], hold: number): QueryResult {
  const rows = LONG_NAMES.slice(0, 10).map((name, n) =>
    field(
      name,
      "string",
      times.map((_, i) => {
        const at = jitter(Math.floor(i / hold), n);
        if (at < -0.38) return "ausgefallen";
        if (at < -0.2) return "eingeschränkt";
        return at > 0.42 ? "unbekannt" : "ok";
      }),
    ),
  );
  return frame(field("Zeit", "time", times), ...rows);
}

/** States as numbers, as an agent sends them: 0 fine, 1 warning, 2 down. */
function numberStates(): QueryResult {
  const numbers = (text: string) => states(text).map((s) => ["ok", "warning", "down"].indexOf(s));
  return overTime(
    field("Webshop", "number", numbers("o30 w6 d4 o33")),
    field("Zahlung", "number", numbers("o12 w9 o52")),
    field("Lager", "number", numbers("o44 d8 w5 o16")),
  );
}

/** Loads in steps of ten, so the legend stays a short list. */
function loadHistory(): QueryResult {
  return frame(
    field("Zeit", "time", CHECKS),
    ...["Webshop", "Zahlung", "Lager"].map((name, n) =>
      field(
        name,
        "number",
        curve(68, 21, n, 0, CHECKS.length).map((v) => Math.min(100, Math.round(v / 10) * 10)),
      ),
    ),
  );
}

// Documents

/** The type names the server's schema uses for the values of these documents. */
function schemaType(value: unknown): string {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  if (typeof value === "object") {
    return "$type" in (value as object) ? String((value as { $type: unknown }).$type) : "object";
  }
  if (typeof value === "number") return Number.isInteger(value) ? "int" : "double";
  return typeof value === "boolean" ? "bool" : "string";
}

/** The schema as the server samples it: every path with its coverage and its types' shares. */
function schemaOf(documents: readonly unknown[]): FieldSchema[] {
  const paths = new Map<string, Map<string, Set<number>>>();
  const walk = (value: unknown, path: string, document: number) => {
    const type = schemaType(value);
    if (path !== "") {
      const types = paths.get(path) ?? new Map<string, Set<number>>();
      types.set(type, (types.get(type) ?? new Set<number>()).add(document));
      paths.set(path, types);
    }
    if (type === "array") {
      for (const item of value as unknown[]) walk(item, `${path}[]`, document);
    } else if (type === "object") {
      for (const [key, child] of Object.entries(value as object)) {
        walk(child, path === "" ? key : `${path}.${key}`, document);
      }
    }
  };
  documents.forEach((document, index) => {
    walk(document, "", index);
  });
  return [...paths].map(([path, types]) => {
    const present = new Set([...types.values()].flatMap((found) => [...found])).size;
    return {
      path,
      coverage: present / documents.length,
      types: [...types]
        .map(([name, found]) => ({ name, share: found.size / present }))
        .sort((a, b) => b.share - a.share),
    };
  });
}

function documents(list: unknown[]): QueryResult {
  return {
    shape: "documents",
    documents: { documents: list, schema: schemaOf(list), notices: [] },
  };
}

function objectId(index: number) {
  return { $type: "objectId", value: `665f1c2e9b1e4a0001a1b0${String(index).padStart(2, "0")}` };
}

/** Dates arrive as Unix milliseconds in text. */
function date(ms: number) {
  return { $type: "date", value: String(ms) };
}

/** Twelve orders with a nested customer and a list of items; some have a note. */
function orders(): QueryResult {
  return documents(
    range(12, (i) => {
      const items = range((i % 3) + 1, (n) => {
        const [product, price] = pick(PRODUCTS, i + n);
        return { product, quantity: ((i + n) % 3) + 1, price };
      });
      return {
        _id: objectId(i),
        orderId: `A-2025-${1040 + i}`,
        status: pick(["offen", "bezahlt", "versendet", "bezahlt"], i),
        orderedAt: date(WIDGETS_NOW - (12 + i * 27) * MINUTE),
        customer: {
          name: pick(CUSTOMERS, i),
          region: pick(REGIONS, i),
          address: { city: pick(["Hamburg", "Berlin", "München", "Köln"], i), country: "DE" },
        },
        items,
        total: round(
          items.reduce((sum, item) => sum + item.quantity * item.price, 0),
          2,
        ),
        ...(i % 4 === 1 ? { note: "Bitte beim Nachbarn abgeben" } : {}),
      };
    }),
  );
}

/** Assets nested eight levels deep, with long names, keys and texts. */
function assets(): QueryResult {
  return documents(
    range(12, (i) => ({
      _id: objectId(40 + i),
      bezeichnung: `${pick(LONG_NAMES, i)}, Schrank ${i + 1}, Höheneinheit ${12 + i}`,
      beschreibung:
        "Speichersystem mit redundanter Stromversorgung und eigener Kühlung. Der Wartungsvertrag " +
        "umfasst den Austausch defekter Teile am nächsten Arbeitstag, die jährliche Begehung " +
        "sowie die Prüfung der Verkabelung nach jedem Umbau in derselben Reihe.",
      zustaendigkeit: {
        abteilung: "Infrastruktur und Rechenzentrumsbetrieb, Gruppe Speichersysteme",
        ansprechperson: { name: pick(CUSTOMERS, i), erreichbarkeit: "werktags 07:00 bis 19:00" },
      },
      standort: {
        gebaeude: {
          name: pick(LONG_NAMES, i),
          halle: {
            nummer: (i % 5) + 1,
            reihe: {
              kennung: pick(["A", "B", "C", "D"], i),
              schrank: {
                nummer: i + 1,
                einschub: {
                  position: 12 + i,
                  netzteile: [
                    {
                      seriennummer: `NT-${88_120 + i}-LINKS`,
                      leistung: { nenn: 1600, ist: 812.5 },
                    },
                    {
                      seriennummer: `NT-${88_120 + i}-RECHTS`,
                      leistung: { nenn: 1600, ist: 790 },
                    },
                  ],
                },
              },
            },
          },
        },
      },
      messwerte: range(8, (n) => ({
        zeitpunkt: date(WIDGETS_NOW - (i * 8 + n) * 15 * MINUTE),
        zulufttemperatur: round(21 + 6 * jitter(i * 8 + n, 3)),
        auslastungDerSchreibzwischenspeicher: round(55 + 60 * jitter(i * 8 + n, 7)),
      })),
      pruefsumme: `sha256:${"9f86d081884c7d659a2feaa0c55ad015".repeat(2)}`,
      ...(i % 3 === 0 ? { letzteStoerung: "Lüfter 2 ausgefallen, am Folgetag ersetzt" } : {}),
    })),
  );
}

// Graphs

/** A graph with the schema its nodes and edges have. */
function graph(nodes: Node[], edges: Edge[], paths?: GraphPath[]): QueryResult {
  const propertyKeys: Record<string, string[]> = {};
  for (const node of nodes) {
    for (const label of node.labels) {
      propertyKeys[label] = [
        ...new Set([...(propertyKeys[label] ?? []), ...Object.keys(node.properties)]),
      ];
    }
  }
  const set: GraphSet = {
    nodes,
    edges,
    ...(paths === undefined ? {} : { paths }),
    schema: {
      labels: Object.keys(propertyKeys),
      edgeTypes: [...new Set(edges.map((edge) => edge.type))],
      propertyKeys,
    },
  };
  return { shape: "graph", graph: set };
}

function node(id: string, label: string, name: string, more: Record<string, unknown> = {}): Node {
  return { id, labels: [label], properties: { name, ...more } };
}

/** An edge named by its ends, so a path can name it as well. */
function edge(from: string, type: string, to: string, properties: Edge["properties"] = {}): Edge {
  return { id: edgeId(from, to), type, from, to, properties };
}

function edgeId(from: string, to: string): string {
  return `${from}-${to}`;
}

/** Customers, what they bought and the groups the products belong to: 12 nodes, 16 edges. */
function shopGraph(): QueryResult {
  const bought: [from: string, to: string][] = [
    ["k1", "p1"],
    ["k1", "p2"],
    ["k1", "p3"],
    ["k2", "p1"],
    ["k2", "p4"],
    ["k3", "p2"],
    ["k3", "p3"],
    ["k4", "p3"],
    ["k4", "p4"],
    ["k5", "p1"],
    ["k5", "p3"],
  ];
  const belongs: [from: string, to: string][] = [
    ["p1", "g1"],
    ["p2", "g2"],
    ["p3", "g2"],
    ["p4", "g3"],
    ["p4", "g2"],
  ];
  return graph(
    [
      ...[...CUSTOMERS, "Eva Lind"].map((name, i) =>
        node(`k${i + 1}`, "Kunde", name, { region: pick(REGIONS, i) }),
      ),
      ...PRODUCTS.map(([name, price], i) => node(`p${i + 1}`, "Produkt", name, { price })),
      node("g1", "Warengruppe", "Licht"),
      node("g2", "Warengruppe", "Arbeitsplatz"),
      node("g3", "Warengruppe", "Zubehör"),
    ],
    [
      ...bought.map(([from, to], i) => edge(from, "KAUFTE", to, { quantity: (i % 3) + 1 })),
      ...belongs.map(([from, to]) => edge(from, "GEHÖRT_ZU", to)),
    ],
  );
}

/** Who leads whom in a company, from the top down: 15 nodes. */
function companyTree(): QueryResult {
  const teams: [area: string, teams: string[]][] = [
    ["Vertrieb", ["Innendienst", "Außendienst", "Marketing"]],
    ["Technik", ["Entwicklung", "Betrieb", "Support"]],
    ["Finanzen", ["Buchhaltung", "Einkauf"]],
    ["Personal", ["Ausbildung", "Verwaltung"]],
  ];
  const nodes = [node("top", "Leitung", "Geschäftsführung")];
  const edges: Edge[] = [];
  teams.forEach(([area, names], a) => {
    nodes.push(node(`b${a}`, "Bereich", area));
    edges.push(edge("top", "LEITET", `b${a}`));
    names.forEach((name, n) => {
      nodes.push(node(`t${a}${n}`, "Team", name));
      edges.push(edge(`b${a}`, "LEITET", `t${a}${n}`));
    });
  });
  return graph(nodes, edges);
}

const RACKS = 12;
const SERVERS = 24;

/** Three sites with four racks each and two servers per rack under one root: 40 nodes. */
function plantNodes(): Node[] {
  return [
    node("root", "Verbund", "Gesamtverbund aller Rechenzentren und Außenstellen"),
    ...range(3, (s) => node(`s${s}`, "Standort", pick(LONG_NAMES, s * 2))),
    ...range(RACKS, (r) =>
      node(`r${r}`, "Schrank", `Serverschrank ${r + 1} (Doppelboden, wassergekühlte Rücktür)`),
    ),
    ...range(SERVERS, (v) =>
      node(`v${v}`, "Server", `speicherknoten-${v + 1}.produktion.rechenzentrum.example`),
    ),
  ];
}

function plantEdges(): Edge[] {
  return [
    ...range(3, (s) => edge("root", "ENTHÄLT", `s${s}`)),
    ...range(RACKS, (r) => edge(`s${Math.floor(r / 4)}`, "ENTHÄLT", `r${r}`)),
    ...range(SERVERS, (v) => edge(`r${Math.floor(v / 2)}`, "ENTHÄLT", `v${v}`)),
  ];
}

/** Ten servers copy their data to one in another rack. */
function copyEdges(): Edge[] {
  return range(10, (v) =>
    edge(`v${v}`, "REPLIZIERT_NACH", `v${v + 12}`, {
      verzoegerung: `${round(4 + 6 * (jitter(v, 2) + 0.5))} Millisekunden`,
    }),
  );
}

function pathOf(...nodes: string[]): GraphPath {
  return { nodes, edges: nodes.slice(1).map((to, i) => edgeId(nodes[i] as string, to)) };
}

/** Three ways from the plant to the customer, over 3, 4 and 5 places, with the distance in km. */
function routes(): QueryResult {
  const road = (from: string, to: string, distance: number) =>
    edge(from, "TRANSPORT", to, { distance });
  return graph(
    [
      node("werk", "Werk", "Werk Dresden"),
      node("lager", "Lager", "Lager Leipzig"),
      node("umschlag", "Umschlag", "Umschlag Erfurt"),
      node("depot", "Depot", "Depot Frankfurt"),
      node("kunde", "Kunde", "Kunde Mainz"),
    ],
    [
      road("werk", "depot", 462),
      road("werk", "lager", 116),
      road("lager", "depot", 391),
      road("lager", "umschlag", 146),
      road("umschlag", "depot", 258),
      road("depot", "kunde", 42),
    ],
    [
      pathOf("werk", "depot", "kunde"),
      pathOf("werk", "lager", "depot", "kunde"),
      pathOf("werk", "lager", "umschlag", "depot", "kunde"),
    ],
  );
}

/** Eight ways from the root down to a server and on to its copy. */
function longPaths(): QueryResult {
  return graph(
    plantNodes(),
    [...plantEdges(), ...copyEdges()],
    range(8, (v) => {
      const rack = Math.floor(v / 2);
      return pathOf("root", `s${Math.floor(rack / 4)}`, `r${rack}`, `v${v}`, `v${v + 12}`);
    }),
  );
}

// Map

const CITIES: readonly (readonly [name: string, lat: number, lon: number, value: number])[] = [
  ["Hamburg", 53.55, 9.99, 48_200],
  ["Berlin", 52.52, 13.4, 61_700],
  ["München", 48.14, 11.58, 56_900],
  ["Köln", 50.94, 6.96, 39_400],
  ["Wien", 48.21, 16.37, 33_800],
  ["Zürich", 47.37, 8.54, 27_500],
  ["Paris", 48.86, 2.35, 44_100],
  ["Amsterdam", 52.37, 4.9, 22_600],
  ["Kopenhagen", 55.68, 12.57, 15_900],
  ["Warschau", 52.23, 21.01, 18_300],
];

function cityMap(): QueryResult {
  return frame(
    field(
      "Stadt",
      "string",
      CITIES.map(([name]) => name),
    ),
    field(
      "lat",
      "number",
      CITIES.map(([, lat]) => lat),
    ),
    field(
      "lon",
      "number",
      CITIES.map(([, , lon]) => lon),
    ),
    field(
      "Umsatz",
      "number",
      CITIES.map(([, , , value]) => value),
    ),
  );
}

/** Four places around every city, close enough that some are bundled. */
function crowdedMap(): QueryResult {
  const places = range(40, (i) => ({ city: pick(CITIES, Math.floor(i / 4)), i }));
  return frame(
    field(
      "Stadt",
      "string",
      places.map(
        ({ city, i }) => `Auslieferungslager ${city[0]}, Gewerbegebiet Abschnitt ${(i % 4) + 1}`,
      ),
    ),
    field(
      "lat",
      "number",
      places.map(({ city, i }) => round(city[1] + 1.6 * jitter(i, 1), 3)),
    ),
    field(
      "lon",
      "number",
      places.map(({ city, i }) => round(city[2] + 2.4 * jitter(i, 2), 3)),
    ),
    field(
      "Umsatz",
      "number",
      places.map(({ city, i }) => Math.round(city[3] * (0.6 + jitter(i, 3)))),
    ),
  );
}

// Traces

/** `start` in ms of Unix time; spans count in microseconds. */
function span(
  traceId: string,
  id: number,
  parent: number | null,
  names: readonly [service: string, operation: string],
  start: number,
  duration: number,
  more: Partial<Span> = {},
): Span {
  const hex = (n: number) => n.toString(16).padStart(16, "a0c4e1f2b7d90000");
  return {
    traceId,
    spanId: hex(id),
    ...(parent === null ? {} : { parentSpanId: hex(parent) }),
    service: names[0],
    operation: names[1],
    start: Math.round(start * 1000),
    duration: Math.round(duration * 1000),
    status: "unset",
    kind: "internal",
    attributes: {},
    events: [],
    links: [],
    ...more,
  };
}

/** One checkout over four services; the payment provider does not answer in time. */
function checkoutTrace(): QueryResult {
  const id = "4bf92f3577b34da6a3ce929d0e0e4736";
  const at = WIDGETS_NOW - 20 * MINUTE;
  const spans = [
    span(id, 1, null, ["webshop", "GET /kasse"], at, 1240, { kind: "server" }),
    span(id, 2, 1, ["webshop", "sitzung.laden"], at + 8, 34),
    span(id, 3, 1, ["bestellung", "POST /bestellungen"], at + 52, 1120, { kind: "server" }),
    span(id, 4, 3, ["bestellung", "warenkorb.lesen"], at + 60, 85, { kind: "client" }),
    span(id, 5, 3, ["lager", "Reservieren"], at + 160, 290, { kind: "server" }),
    span(id, 6, 5, ["lager", "bestand.lesen"], at + 170, 120, { kind: "client" }),
    span(id, 7, 5, ["lager", "bestand.buchen"], at + 300, 140, { kind: "client" }),
    span(id, 8, 3, ["zahlung", "Abbuchen"], at + 470, 610, { kind: "server" }),
    span(id, 9, 8, ["zahlung", "betrug.prüfen"], at + 480, 40),
    span(id, 10, 8, ["zahlung", "anbieter.autorisieren"], at + 530, 540, {
      kind: "client",
      status: "error",
      statusMessage: "Zeitüberschreitung nach 3 Versuchen",
      attributes: { "http.request.method": "POST", "http.response.status_code": 504 },
      events: [
        {
          time: Math.round((at + 710) * 1000),
          name: "retry",
          attributes: { "retry.attempt": 1 },
        },
      ],
    }),
    span(id, 11, 3, ["bestellung", "bestellung.anlegen"], at + 1085, 80),
    span(id, 12, 1, ["webshop", "seite.rendern"], at + 1180, 52),
  ];
  return { shape: "trace", trace: { spans } };
}

const LONG_SERVICES = [
  "kundenportal-weboberflaeche-produktion",
  "schnittstellenvermittlung-extern",
  "bestellverwaltung-auftragsannahme",
  "lagerverwaltung-bestandsreservierung",
  "zahlungsabwicklung-kreditkarten",
  "betrugserkennung-echtzeitbewertung",
  "versandplanung-tourenoptimierung",
  "benachrichtigungsdienst-elektronische-post",
  "stammdatenverwaltung-kundenkonten",
  "protokollierung-revisionssichere-ablage",
];

/** Spans whose children, three at most, share their parent's time. */
function longTrace(t: number, count: number): Span[] {
  const traceId = `${(t + 1).toString(16).padStart(2, "0")}c91e77aa11bb22cc33dd44ee55ff66`;
  const times: { start: number; duration: number }[] = [];
  return range(count, (i) => {
    const parent = i === 0 ? null : Math.floor((i - 1) / 3);
    const above = parent === null ? undefined : times[parent];
    const time =
      above === undefined
        ? { start: WIDGETS_NOW - (5 + t * 28) * MINUTE, duration: 2400 - t * 170 }
        : {
            start: above.start + above.duration * (0.04 + ((i - 1) % 3) * 0.31),
            duration: above.duration * (0.29 + 0.08 * jitter(i, t)),
          };
    times.push(time);
    const service = i === 0 ? pick(LONG_SERVICES, t % 3) : pick(LONG_SERVICES, i + t);
    const operation =
      i === 0
        ? `POST /schnittstelle/v2/bestellungen/{bestellnummer}/positionen/${t + 1}/bestätigen`
        : `verarbeitungsschritt.${i}.prüfen-und-dauerhaft-speichern`;
    const failed: Partial<Span> =
      t % 4 === 1 && i === count - 1
        ? { status: "error", statusMessage: "Der Zielspeicher hat die Annahme verweigert" }
        : {};
    return span(
      traceId,
      i + 1,
      parent === null ? null : parent + 1,
      [service, operation],
      time.start,
      time.duration,
      { kind: i === 0 ? "server" : "internal", ...failed },
    );
  });
}

/** Twelve traces, shown as a list; the first one has 28 spans. */
function manyTraces(): QueryResult {
  return {
    shape: "trace",
    trace: { spans: range(12, (t) => longTrace(t, t === 0 ? 28 : 5 + (t % 6))).flat() },
  };
}

// Text

const NOTE = [
  "## Schichtübergabe",
  "",
  "Der Webshop läuft seit 08:15 Uhr wieder **ohne Einschränkung**. Die Zahlungen werden bis",
  "zum Mittag noch beobachtet.",
  "",
  "- Lager Nord: Inventur ab 14 Uhr",
  "- Region Süd: neue Preise ab morgen",
  "- Rückfragen an die Leitstelle",
].join("\n");

const LONG_NOTE = [
  "# Betriebshandbuch für das Rechenzentrum Frankfurt am Main, Halle 3",
  "",
  "Dieses Dokument beschreibt die **regelmäßigen Aufgaben** der Betriebsmannschaft, die",
  "Ansprechpersonen und das Vorgehen bei Störungen. Es gilt für alle Reihen im *Kaltgang* und",
  "für die Netzersatzanlage im Untergeschoss.",
  "",
  "## Tägliche Begehung",
  "",
  "1. Zulufttemperatur an allen Messpunkten ablesen und mit dem Vortag vergleichen",
  "2. Anzeigen der Stromversorgung in Reihe A bis F prüfen",
  "3. Auffälligkeiten mit Uhrzeit und Schranknummer in das Übergabeprotokoll eintragen",
  "",
  "## Grenzwerte",
  "",
  "| Messgröße | Normalbereich | Warnung ab | Kritisch ab | Zuständig |",
  "| --- | --- | --- | --- | --- |",
  "| Zulufttemperatur im Kaltgang | 18 bis 24 °C | 26 °C | 30 °C | Gebäudetechnik |",
  "| Relative Luftfeuchtigkeit | 40 bis 55 % | 60 % | 70 % | Gebäudetechnik |",
  "| Auslastung der Notstromversorgung | bis 60 % | 70 % | 90 % | Elektrotechnik |",
  "| Belegung der Speichersysteme | bis 75 % | 80 % | 95 % | Speichersysteme |",
  "",
  "## Neustart eines Dienstes",
  "",
  "```",
  "systemctl status bestellverwaltung-auftragsannahme.service --no-pager --full --lines=200",
  "systemctl restart bestellverwaltung-auftragsannahme.service",
  "```",
  "",
  "> Ein Neustart während der Geschäftszeiten braucht die Zustimmung der Leitstelle.",
  "",
  "### Weitere Unterlagen",
  "",
  "- [Wartungsplan und Ansprechpersonen für alle Standorte](https://example.com/wartungsplan)",
  "- Donaudampfschifffahrtsgesellschaftskapitänsverzeichnis als Beispiel für ein langes Wort",
  "- Einstellungen in `/etc/bestellverwaltung/auftragsannahme/produktion/einstellungen.toml`",
].join("\n");

/** Every panel type in registry order with its cases. */
const SAMPLES: Record<string, Samples> = {
  timeseries: {
    typical: () => ({
      result: overTime(
        field("Umsatz Region Nord", "number", curve(420, 70, 0)),
        field("Umsatz Region Ost", "number", curve(310, 45, 2)),
        field("Umsatz Region Süd", "number", curve(530, 80, 4)),
      ),
    }),
    crowded: () => ({ result: overTime(...longSeries(12)) }),
    withUnits: () => ({
      fieldConfig: { defaults: { ...PERCENT, thresholdDisplay: "lines" } },
      result: overTime(
        field("Prozessor", "number", curve(64, 20, 1)),
        field("Arbeitsspeicher", "number", curve(48, 9, 3)),
      ),
    }),
  },
  stat: {
    typical: () => ({ result: overTime(field("Bestellungen", "number", curve(248, 40, 1, 0))) }),
    crowded: () => ({ result: overTime(...longSeries(10)) }),
    withUnits: () => ({
      options: { colorMode: "value" },
      fieldConfig: {
        defaults: {
          unit: "ms",
          decimals: 0,
          thresholds: thresholds("ok", [250, "warn"], [500, "critical"]),
        },
      },
      result: overTime(field("Antwortzeit", "number", curve(310, 60, 0))),
    }),
  },
  gauge: {
    typical: () => ({
      fieldConfig: {
        defaults: { min: 0, max: 100, thresholds: thresholds("ok", [80, "critical"]) },
      },
      result: frame(field("Auslastung", "number", [63])),
    }),
    crowded: () => ({
      fieldConfig: {
        defaults: { min: 0, max: 100, thresholds: thresholds("ok", [80, "critical"]) },
      },
      result: overTime(...longSeries(10)),
    }),
    withUnits: () => ({
      fieldConfig: { defaults: { ...PERCENT, decimals: 1 } },
      result: frame(field("Belegter Speicher", "number", [82.4])),
    }),
  },
  bargauge: {
    typical: () => ({
      result: frame(
        field("Region", "string", REGIONS),
        field("Bestellungen", "number", [182, 124, 236, 157]),
      ),
    }),
    crowded: () => ({ result: longCategories() }),
    withUnits: () => ({
      fieldConfig: { defaults: PERCENT },
      result: frame(
        field("Laufwerk", "string", ["System", "Daten", "Protokolle", "Sicherung"]),
        field("Belegt", "number", [41.5, 76.8, 93.2, 58.1]),
      ),
    }),
  },
  bar: {
    typical: () => ({ result: salesByMonth() }),
    crowded: () => ({
      result: frame(
        field("Standort", "string", LONG_NAMES.slice(0, 10)),
        ...[
          "Leistungsaufnahme der Server im Jahresmittel",
          "Leistungsaufnahme der Kühlung im Jahresmittel",
          "Leistungsaufnahme der Netztechnik im Jahresmittel",
          "Verluste der unterbrechungsfreien Stromversorgung",
        ].map((name, n) =>
          field(
            name,
            "number",
            range(10, (i) => round(70 - n * 14 + 36 * jitter(i, n))),
          ),
        ),
      ),
    }),
    // One series: the bars take the colours of the steps their values fall in.
    withUnits: () => ({
      fieldConfig: {
        defaults: {
          unit: "currency:EUR",
          decimals: 0,
          thresholds: thresholds("critical", [25_000, "warn"], [45_000, "ok"]),
        },
      },
      result: salesByRegion(),
    }),
  },
  table: {
    typical: () => ({ result: orderTable() }),
    crowded: () => ({ result: wideTable() }),
    withUnits: () => ({
      fieldConfig: {
        defaults: {},
        overrides: [
          {
            matcher: { type: "name", value: "Auslastung" },
            properties: { ...PERCENT, cellDisplay: "color-background" },
          },
          {
            matcher: { type: "name", value: "Speicher" },
            properties: { ...PERCENT, cellDisplay: "gauge" },
          },
          { matcher: { type: "name", value: "Datenmenge" }, properties: { unit: "bytes" } },
          {
            matcher: { type: "name", value: "Antwortzeit" },
            properties: {
              unit: "ms",
              cellDisplay: "color-text",
              thresholds: thresholds("ok", [250, "warn"], [350, "critical"]),
            },
          },
        ],
      },
      result: serverTable(),
    }),
  },
  piechart: {
    typical: () => ({ result: salesByRegion() }),
    crowded: () => ({ result: longCategories() }),
    // The pie offers no thresholds: a unit only.
    withUnits: () => ({
      options: { pieType: "donut" },
      fieldConfig: { defaults: { unit: "currency:EUR", decimals: 0 } },
      result: salesByRegion(),
    }),
  },
  histogram: {
    typical: () => ({ result: frame(field("Bestellwert", "number", gathered(200, 180, 110, 1))) }),
    crowded: () => ({
      result: frame(
        ...LONG_NAMES.slice(0, 8).map((name, n) =>
          field(name, "number", gathered(120, 60 + n * 14, 38, n)),
        ),
      ),
    }),
    // It draws no thresholds: a unit on the value axis only.
    withUnits: () => ({
      fieldConfig: { defaults: { unit: "ms", decimals: 0 } },
      result: frame(field("Antwortzeit", "number", gathered(200, 240, 150, 3))),
    }),
  },
  xy: {
    typical: () => ({ options: { seriesBy: "Region" }, result: ordersXY() }),
    crowded: () => ({ options: { seriesBy: "Standort" }, result: sitesXY() }),
    withUnits: () => ({
      options: { seriesBy: "Region" },
      fieldConfig: {
        defaults: { unit: "ms", thresholds: thresholds("ok", [300, "warn"], [450, "critical"]) },
        overrides: [
          {
            matcher: { type: "name", value: "Bestellwert" },
            properties: { unit: "currency:EUR", decimals: 0 },
          },
        ],
      },
      result: ordersXY(),
    }),
  },
  trend: {
    typical: () => ({ result: motorTrend() }),
    crowded: () => ({ result: sitesTrend() }),
    withUnits: () => ({
      fieldConfig: {
        defaults: {
          unit: "celsius",
          thresholds: thresholds("ok", [70, "warn"], [90, "critical"]),
          thresholdDisplay: "lines",
        },
        overrides: [
          { matcher: { type: "name", value: "Drehzahl" }, properties: { unit: "suffix:U/min" } },
        ],
      },
      result: frame(
        field("Drehzahl", "number", SPEEDS),
        field(
          "Öltemperatur",
          "number",
          SPEEDS.map((_, i) => round(52 + (i / 6.2) ** 2 + 2 * jitter(i, 1))),
        ),
        field(
          "Kühlwassertemperatur",
          "number",
          SPEEDS.map((_, i) => round(61 + (i / 9) ** 2 + 2 * jitter(i, 5))),
        ),
      ),
    }),
  },
  heatmap: {
    // Two points per column (73 points): with the default of 40 every other column would be pale.
    typical: () => ({ options: { xBuckets: 36 }, result: responseTimes() }),
    // One row per field, named by it.
    crowded: () => ({
      options: { mode: "buckets", xBuckets: 36 },
      result: overTime(...longSeries(12)),
    }),
    // It draws no thresholds: a unit on the bounds only.
    withUnits: () => ({
      options: { xBuckets: 36, scale: "sqrt" },
      fieldConfig: { defaults: { unit: "ms", decimals: 0, min: 80, max: 330 } },
      result: responseTimes(),
    }),
  },
  "state-timeline": {
    typical: () => ({ result: serviceStates() }),
    crowded: () => ({ result: longStates(TIMES, 6) }),
    withUnits: () => ({
      fieldConfig: {
        defaults: {
          mappings: [
            { type: "value", value: "0", text: "In Ordnung", tone: "ok" },
            { type: "value", value: "1", text: "Warnung", tone: "warn" },
            { type: "value", value: "2", text: "Ausfall", tone: "critical" },
          ],
        },
      },
      result: numberStates(),
    }),
  },
  "status-history": {
    typical: () => ({ result: checkStates() }),
    crowded: () => ({ result: longStates(CHECKS, 2) }),
    withUnits: () => ({ fieldConfig: { defaults: PERCENT }, result: loadHistory() }),
  },
  documents: {
    typical: () => ({ result: orders() }),
    crowded: () => ({ result: assets() }),
  },
  schema: {
    typical: () => ({ result: orders() }),
    crowded: () => ({ result: assets() }),
  },
  distribution: {
    typical: () => ({ options: { path: "total" }, result: orders() }),
    // A text field: its most common values, each a long name.
    crowded: () => ({ options: { path: "standort.gebaeude.name" }, result: assets() }),
  },
  document: {
    typical: () => ({ options: { titlePath: "orderId" }, result: orders() }),
    crowded: () => ({ options: { titlePath: "bezeichnung" }, result: assets() }),
  },
  network: {
    typical: () => ({ result: shopGraph() }),
    crowded: () => ({
      options: { labels: "always" },
      result: graph(plantNodes(), [...plantEdges(), ...copyEdges()]),
    }),
  },
  hierarchy: {
    typical: () => ({ result: companyTree() }),
    crowded: () => ({ options: { labels: "always" }, result: graph(plantNodes(), plantEdges()) }),
  },
  path: {
    typical: () => ({ result: routes() }),
    crowded: () => ({ result: longPaths() }),
  },
  map: {
    typical: () => ({
      options: { layers: [{ kind: "points", valueField: "Umsatz" }] },
      result: cityMap(),
    }),
    crowded: () => ({
      options: { layers: [{ kind: "points", valueField: "Umsatz" }] },
      result: crowdedMap(),
    }),
  },
  trace: {
    typical: () => ({ result: checkoutTrace() }),
    crowded: () => ({ result: manyTraces() }),
  },
  text: {
    typical: () => ({ options: { mode: "markdown", content: NOTE } }),
    crowded: () => ({ options: { mode: "markdown", content: LONG_NOTE } }),
  },
};

/** The ids of all panel types, in registry order. */
export const TYPES: readonly string[] = Object.keys(SAMPLES);

function samplesOf(type: string): Samples {
  const samples = Object.hasOwn(SAMPLES, type) ? SAMPLES[type] : undefined;
  if (samples === undefined) {
    throw new Error(`no widget data for the panel type "${type}"`);
  }
  return samples;
}

function caseOf(type: string, { options, fieldConfig, result }: Sample): WidgetCase {
  const results: Record<string, QueryOutcome> = result === undefined ? {} : { A: { result } };
  return {
    type,
    ...(options === undefined ? {} : { options }),
    ...(fieldConfig === undefined ? {} : { fieldConfig }),
    refIds: Object.keys(results),
    results,
  };
}

/** The same kind of answer without anything in it; a frame keeps its fields. */
function emptied(result: QueryResult): QueryResult {
  switch (result.shape) {
    case "frame":
      return frame(...result.frame.fields.map(({ name, type }) => field(name, type, [])));
    case "documents":
      return documents([]);
    case "graph":
      return graph([], []);
    case "trace":
      return { shape: "trace", trace: { spans: [] } };
  }
}

/** Ordinary data: what a typical user would show with this type. */
export function typical(type: string): WidgetCase {
  return caseOf(type, samplesOf(type).typical());
}

/** Many series, items or nodes with names longer than the room they have. */
export function crowded(type: string): WidgetCase {
  return caseOf(type, samplesOf(type).crowded());
}

/** With a unit and thresholds or mappings; undefined where the type reads no field options. */
export function withUnits(type: string): WidgetCase | undefined {
  const sample = samplesOf(type).withUnits?.();
  return sample === undefined ? undefined : caseOf(type, sample);
}

/** The typical case with its query answered with nothing, or with empty content for text. */
export function empty(type: string): WidgetCase {
  const sample = samplesOf(type).typical();
  return caseOf(
    type,
    sample.result === undefined
      ? { options: { ...sample.options, content: "" } }
      : { ...sample, result: emptied(sample.result) },
  );
}
