import { attrs, oneOf, WORDS } from "./options";
import type { ExampleSpec } from "./types";

export const FACTS = {
  en: [
    { term: "Data source", value: "Orders" },
    { term: "Rows read", value: "1,200" },
    { term: "Duration", value: "0.2 s" },
  ],
  de: [
    { term: "Datenquelle", value: "Bestellungen" },
    { term: "Gelesene Zeilen", value: "1.200" },
    { term: "Dauer", value: "0,2 s" },
  ],
};

export const spec: ExampleSpec = {
  height: 170,
  align: "stretch",
  options: [
    oneOf("columns", { en: "Columns", de: "Spalten" }, "aligned", "stacked"),
    oneOf("size", WORDS.size, "small", "medium"),
  ],
  imports: { FactList: ["FactList"] },
  code: (values, locale) =>
    [
      `<FactList${attrs({
        columns: values.columns === "stacked" ? "stacked" : null,
        size: values.size === "medium" ? "medium" : null,
      })}`,
      "  items={[",
      ...FACTS[locale].map(({ term, value }) => `    { term: "${term}", value: "${value}" },`),
      "  ]}",
      "/>",
    ].join("\n"),
};
