import { attrs, oneOf, WORDS } from "./options";
import type { ExampleSpec } from "./types";

/** Types whose marks the example shows side by side; the last one is no built-in type. */
export const SOURCE_TYPES = ["postgres", "mongodb", "neo4j", "prometheus", "weather"] as const;

export const SOURCE_TEXT = { en: { plugin: "Weather" }, de: { plugin: "Wetter" } };

export const spec: ExampleSpec = {
  height: 100,
  options: [oneOf("size", WORDS.size, "medium", "small")],
  imports: { SourceMark: ["SourceMark"] },
  code: (values) =>
    `<SourceMark${attrs({ type: "postgres", size: values.size === "small" ? "small" : null, label: "PostgreSQL" })} />`,
};
