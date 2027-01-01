import { attrs, oneOf, WORDS } from "./options";
import type { ExampleSpec } from "./types";

/** Built-in types with their names, side by side. */
export const SOURCES = [
  { type: "postgres", name: "PostgreSQL" },
  { type: "mongodb", name: "MongoDB" },
  { type: "neo4j", name: "Neo4j" },
  { type: "prometheus", name: "Prometheus" },
] as const;

/** A plugin's type has a dot in its id. */
export const PLUGIN = { type: "example.weather", en: "Weather", de: "Wetter" };

export const spec: ExampleSpec = {
  height: 100,
  options: [oneOf("size", WORDS.size, "medium", "small")],
  imports: { SourceMark: ["SourceMark"] },
  code: (values, locale) => {
    const size = values.size === "small" ? "small" : null;
    return [
      `<SourceMark${attrs({ type: "postgres", size, label: "PostgreSQL" })} />`,
      `<SourceMark${attrs({ type: PLUGIN.type, size, label: PLUGIN[locale] })} />`,
    ].join("\n");
  },
};
