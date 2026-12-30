import { attrs, oneOf } from "./options";
import type { ExampleSpec } from "./types";

export const RESULT_TEXT = {
  en: {
    label: "Result: table, 3 rows",
    table: "Table",
    list: "List",
    note: "The first 3 of 12 rows.",
    service: "Service",
    errors: "Errors",
  },
  de: {
    label: "Ergebnis: Tabelle, 3 Zeilen",
    table: "Tabelle",
    list: "Liste",
    note: "Die ersten 3 von 12 Zeilen.",
    service: "Dienst",
    errors: "Fehler",
  },
};

export const spec: ExampleSpec = {
  height: 260,
  align: "stretch",
  options: [
    oneOf(
      "state",
      { en: "State", de: "Zustand" },
      ["ready", "Ready", "Fertig"],
      ["loading", "Loading", "Lädt"],
      ["empty", "Empty", "Leer"],
      ["error", "Failed", "Fehlgeschlagen"],
      ["withheld", "Withheld", "Zurückgehalten"],
    ),
  ],
  imports: { ResultFrame: ["ResultFrame"] },
  code: (values, locale) => {
    const text = RESULT_TEXT[locale];
    return `<ResultFrame${attrs({
      label: text.label,
      state: values.state === "ready" ? null : values.state,
      note: text.note,
    })} views={views} view={view} onView={setView} onEnlarge={open}>…</ResultFrame>`;
  },
};
