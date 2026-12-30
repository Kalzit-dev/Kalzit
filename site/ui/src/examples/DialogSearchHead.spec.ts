import type { ExampleSpec } from "./types";

export const SEARCH_HEAD_TEXT = {
  en: {
    title: "Add a panel",
    close: "Close",
    find: "Find a visualization",
    names: ["Time series", "Table", "Bar chart", "Gauge", "Graph"],
    found: (count: number) => `${count} found`,
  },
  de: {
    title: "Panel hinzufügen",
    close: "Schließen",
    find: "Visualisierung suchen",
    names: ["Zeitreihe", "Tabelle", "Balkendiagramm", "Messuhr", "Graph"],
    found: (count: number) => `${count} gefunden`,
  },
};

export const spec: ExampleSpec = {
  height: 280,
  align: "stretch",
  imports: { DialogSearchHead: ["DialogSearchHead", "DialogSearchField"] },
  code: (_values, locale) => {
    const text = SEARCH_HEAD_TEXT[locale];
    return [
      `<DialogSearchHead title="${text.title}" titleId={titleId} closeLabel="${text.close}" onClose={close}>`,
      `  <DialogSearchField label="${text.find}" value={query} onValueChange={setQuery} onKeyDown={moveThroughHits} count={count} />`,
      '  <p role="status" className="visually-hidden">{count}</p>',
      "</DialogSearchHead>",
    ].join("\n");
  },
};
