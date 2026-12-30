import type { ExampleSpec } from "./types";

export const PATTERN_CONFIRM_TEXT = {
  en: {
    open: "Delete dashboard",
    title: "Delete dashboard?",
    text: "“Service health” and its panels are deleted. This cannot be undone.",
    confirm: "Delete",
  },
  de: {
    open: "Dashboard löschen",
    title: "Dashboard löschen?",
    text: "„Zustand der Dienste“ und seine Panels werden gelöscht. Das lässt sich nicht rückgängig machen.",
    confirm: "Löschen",
  },
};

/** Pattern Dialogs: before something final a ConfirmDialog asks; the focus is on Cancel. */
export const spec: ExampleSpec = { height: 120 };
