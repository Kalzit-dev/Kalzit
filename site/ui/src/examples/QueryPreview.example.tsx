import { QueryPreview } from "../../../../ui/src/components/QueryPreview";
import { QUERIES, QUERY_TEXT } from "./QueryPreview.spec";
import type { ExampleProps } from "./types";

/**
 * The page QueryPreview: a query that is only its text shows the text; one of several parts
 * shows all of them as JSON.
 */
export default function QueryPreviewExample({ locale, values }: ExampleProps) {
  const query = values.query === "json" ? QUERIES.json : QUERIES.sql;
  return <QueryPreview label={QUERY_TEXT[locale].label} query={query} />;
}
