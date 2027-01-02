import { oneOf } from "./options";
import type { ExampleSpec } from "./types";

export const BLOCK_TEXT = {
  en: {
    title: "Favorites",
    settings: "Settings",
    rows: ["Daily business", "Supply chain"],
    empty: "No favorites yet. Mark a dashboard with the star.",
    error: "The server did not answer.",
  },
  de: {
    title: "Favoriten",
    settings: "Einstellungen",
    rows: ["Tagesgeschäft", "Lieferkette"],
    empty: "Noch keine Favoriten. Markiere ein Dashboard mit dem Stern.",
    error: "Der Server hat nicht geantwortet.",
  },
};

const STATES = {
  content: "",
  loading: ' state={{ kind: "loading" }}',
  empty: ' state={{ kind: "empty", text }}',
  error: ' state={{ kind: "error", text, onRetry }}',
  missing: ' state={{ kind: "missing", onRemove }}',
  offline: ' state={{ kind: "offline", time: "10:42" }}',
} as const;

export const spec: ExampleSpec = {
  height: 240,
  align: "stretch",
  options: [
    oneOf(
      "state",
      { en: "State", de: "Zustand" },
      ["content", "content", "Inhalt"],
      ["loading", "loading", "lädt"],
      ["empty", "empty", "leer"],
      ["error", "error", "Fehler"],
      ["missing", "missing", "fehlt"],
      ["offline", "offline", "ohne Verbindung"],
    ),
  ],
  imports: { StartBlock: ["StartBlock"] },
  code: (values, locale) => {
    const state = STATES[values.state as keyof typeof STATES] ?? "";
    const open = `<StartBlock title="${BLOCK_TEXT[locale].title}" entries={entries}${state}`;
    return state === "" || values.state === "offline"
      ? `${open}>\n  <FitList>…</FitList>\n</StartBlock>`
      : `${open} />`;
  },
};
