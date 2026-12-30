import type { ExampleSpec } from "./types";

export const STEPS_TEXT = {
  en: {
    label: "What was done",
    schema: "Schema read",
    schemaMeta: "3 tables, 0.2 s",
    failed: "Query failed",
    reason: "The column “errors” does not exist.",
    again: "Query runs again",
    answer: "Write the answer",
  },
  de: {
    label: "Was getan wurde",
    schema: "Schema gelesen",
    schemaMeta: "3 Tabellen, 0,2 s",
    failed: "Abfrage fehlgeschlagen",
    reason: "Die Spalte „errors“ gibt es nicht.",
    again: "Abfrage läuft erneut",
    answer: "Antwort schreiben",
  },
};

export const spec: ExampleSpec = {
  height: 220,
  align: "stretch",
  imports: { StepList: ["StepList", "Step"] },
  code: (_values, locale) => {
    const text = STEPS_TEXT[locale];
    return [
      `<StepList label="${text.label}">`,
      `  <Step status="done" title="${text.schema}" meta="${text.schemaMeta}" />`,
      `  <Step status="failed" title="${text.failed}">${text.reason}</Step>`,
      `  <Step status="running" title="${text.again}" />`,
      `  <Step status="waiting" title="${text.answer}" />`,
      "</StepList>",
    ].join("\n");
  },
};
