import type { ExampleSpec } from "./types";

export const QUERY_TEXT = {
  en: { label: "Query to save" },
  de: { label: "Zu speichernde Abfrage" },
};

export const QUERIES = {
  sql: {
    sql: "SELECT region, sum(total) AS revenue\nFROM orders\nGROUP BY region\nORDER BY revenue DESC",
  },
  json: { index: "logs-*", lucene: "level:error", size: 100, sort: [{ "@timestamp": "desc" }] },
};

export const spec: ExampleSpec = {
  height: 200,
  align: "stretch",
  options: [
    {
      id: "query",
      label: { en: "Query", de: "Abfrage" },
      values: [
        { value: "sql", label: { en: "text only", de: "nur Text" } },
        { value: "json", label: { en: "several parts", de: "mehrere Teile" } },
      ],
      default: "sql",
    },
  ],
  imports: { QueryPreview: ["QueryPreview"] },
  code: (_values, locale) => `<QueryPreview label="${QUERY_TEXT[locale].label}" query={query} />`,
};
