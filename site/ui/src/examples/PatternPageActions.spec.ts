import type { ExampleSpec } from "./types";

export const PATTERN_PAGE_ACTIONS_TEXT = {
  en: {
    title: "Data sources",
    lead: "Where Kalzit reads data from.",
    add: "New data source",
    card: "Connection",
    test: "Test",
    text: "PostgreSQL at db.example.org, read only.",
  },
  de: {
    title: "Datenquellen",
    lead: "Woher Kalzit Daten liest.",
    add: "Neue Datenquelle",
    card: "Verbindung",
    test: "Testen",
    text: "PostgreSQL auf db.example.org, nur lesend.",
  },
};

/** Pattern Page header actions: the page's action top right; a section's action in its card. */
export const spec: ExampleSpec = { height: 300, align: "stretch" };
