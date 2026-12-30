import type { ExampleSpec } from "./types";

export const TOASTER_TEXT = {
  en: {
    save: "Save",
    saved: "Dashboard saved.",
    remove: "Delete panel",
    removed: "Panel deleted.",
    fail: "Save without connection",
    failed: "The dashboard could not be saved: the server cannot be reached.",
  },
  de: {
    save: "Speichern",
    saved: "Dashboard gespeichert.",
    remove: "Panel löschen",
    removed: "Panel gelöscht.",
    fail: "Ohne Verbindung speichern",
    failed: "Das Dashboard konnte nicht gespeichert werden: Der Server ist nicht erreichbar.",
  },
};

/**
 * The example's own page has the one Toaster, as the app shell has; the buttons call
 * `showToast` from ui/src/lib/toasts. The toasts show in the frame, never over the documentation.
 */
export const spec: ExampleSpec = {
  height: 240,
  align: "start",
  options: [
    {
      id: "kind",
      cases: false,
      label: { en: "Kind", de: "Art" },
      values: [
        { value: "confirmation", label: { en: "confirmation", de: "Bestätigung" } },
        { value: "undo", label: { en: "with Undo", de: "mit Rückgängig" } },
        { value: "error", label: { en: "error", de: "Fehler" } },
      ],
      default: "confirmation",
    },
  ],
  imports: { Toaster: ["Toaster"] },
  code: (values, locale) => {
    const text = TOASTER_TEXT[locale];
    const call =
      values.kind === "undo"
        ? `showToast({ message: "${text.removed}", undo: restore });`
        : values.kind === "error"
          ? `showToast({ message: "${text.failed}", error: true });`
          : `showToast({ message: "${text.saved}" });`;
    return ["// once, in the app shell", "<Toaster />", "", "// anywhere", call].join("\n");
  },
};
