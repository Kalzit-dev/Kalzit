import { onOff, WORDS } from "./options";
import type { ExampleSpec } from "./types";

export const EDITOR_TEXT = {
  en: {
    label: "Query language",
    pattern: "Pattern",
    explain: "Explain",
    query: "Query",
    macros: "Macros",
    status: "Read-only",
    helpLabel: "Editor help",
    help: "Ctrl+Enter runs the query.",
    error: "Line 1: a closing bracket is missing.",
  },
  de: {
    label: "Abfragesprache",
    pattern: "Muster",
    explain: "Erklären",
    query: "Abfrage",
    macros: "Makros",
    status: "Nur lesend",
    helpLabel: "Hilfe zum Editor",
    help: "Strg+Eingabe führt die Abfrage aus.",
    error: "Zeile 1: Eine schließende Klammer fehlt.",
  },
};

export const spec: ExampleSpec = {
  height: 240,
  align: "stretch",
  options: [onOff("error", WORDS.error)],
  imports: { EditorFrame: ["EditorFrame"] },
  code: (values, locale) => {
    const text = EDITOR_TEXT[locale];
    return [
      "<EditorFrame",
      "  head={<SegmentedControl … />}",
      `  headEnd={<Button variant="ghost" size="small">${text.explain}</Button>}`,
      `  foot={<Button variant="ghost" size="small">${text.macros}</Button>}`,
      `  status="${text.status}"`,
      `  help="${text.help}"`,
      `  helpLabel="${text.helpLabel}"`,
      "  helpId={helpId}",
      ...(values.error === "on" ? [`  error="${text.error}"`, "  errorId={errorId}"] : []),
      ">",
      `  <Textarea bare mono aria-label="${text.query}" aria-describedby=${values.error === "on" ? `{\`\${errorId} \${helpId}\`}` : "{helpId}"} … />`,
      "</EditorFrame>",
    ].join("\n");
  },
};
