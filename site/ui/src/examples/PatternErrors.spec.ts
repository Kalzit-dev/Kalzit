import type { ExampleSpec } from "./types";

export const PATTERN_ERRORS_TEXT = {
  en: {
    notice: "The data source cannot be reached. The panels show the last data they had.",
    retry: "Try again",
    field: "Port",
    fieldError: "Enter a number from 1 to 65535.",
    alert: "The source could not be saved: the server did not answer. Your entries are kept.",
    save: "Save",
    background: "Refresh in the background",
    failed: "Refreshing failed: the server cannot be reached. Kalzit tries again in a minute.",
  },
  de: {
    notice:
      "Die Datenquelle ist nicht erreichbar. Die Panels zeigen die letzten Daten, die sie hatten.",
    retry: "Noch einmal versuchen",
    field: "Port",
    fieldError: "Gib eine Zahl von 1 bis 65535 ein.",
    alert:
      "Die Quelle konnte nicht gespeichert werden: Der Server hat nicht geantwortet. Deine Eingaben bleiben erhalten.",
    save: "Speichern",
    background: "Im Hintergrund aktualisieren",
    failed:
      "Aktualisieren ist gescheitert: Der Server ist nicht erreichbar. Kalzit versucht es in einer Minute noch einmal.",
  },
};

/** Pattern Errors: at the field, in the form, in the page, as a toast. */
export const spec: ExampleSpec = { height: 420, align: "stretch" };
