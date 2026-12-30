import type { ExampleSpec } from "./types";

export const PATTERN_EMPTY_TEXT = {
  en: {
    title: "No dashboards yet",
    text: "A dashboard holds panels that show your data. Ask an editor to create the first one.",
  },
  de: {
    title: "Noch keine Dashboards",
    text: "Ein Dashboard hält Panels, die deine Daten zeigen. Bitte jemanden mit Bearbeitungsrecht, das erste anzulegen.",
  },
};

/** Pattern Empty states: without the right to the action, only the sentence stands. */
export const spec: ExampleSpec = { height: 220, align: "stretch" };
