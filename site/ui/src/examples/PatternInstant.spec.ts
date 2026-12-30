import type { ExampleSpec } from "./types";

export const PATTERN_INSTANT_TEXT = {
  en: { label: "Show tips", on: "Tips are on.", off: "Tips are off." },
  de: { label: "Tipps anzeigen", on: "Tipps sind an.", off: "Tipps sind aus." },
};

/** Pattern Forms: a setting applies at once; the toast says what changed and offers Undo. */
export const spec: ExampleSpec = { height: 200, align: "start" };
