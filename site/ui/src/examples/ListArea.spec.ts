import type { ExampleSpec } from "./types";

export const LIST_AREA_TEXT = {
  en: {
    label: "Data sources",
    rows: [
      { name: "Orders", facts: ["PostgreSQL", "Connected", "4 dashboards"] },
      { name: "Fraud rings", facts: ["Neo4j", "Connected", null] },
    ],
  },
  de: {
    label: "Datenquellen",
    rows: [
      { name: "Bestellungen", facts: ["PostgreSQL", "Verbunden", "4 Dashboards"] },
      { name: "Betrugsringe", facts: ["Neo4j", "Verbunden", null] },
    ],
  },
};

/** ListArea: a list that follows its own width; the example's frame is narrower than the steps. */
export const spec: ExampleSpec = {
  height: 160,
  align: "stretch",
  options: [],
  imports: { ListArea: ["ListArea"], List: ["List", "Row"] },
  code: (_values, locale) => {
    const text = LIST_AREA_TEXT[locale];
    return [
      "<ListArea>",
      `  <List columns label="${text.label}">`,
      ...text.rows.map(
        (row) => `    <Row title="${row.name}" facts={${JSON.stringify(row.facts)}} />`,
      ),
      "  </List>",
      "</ListArea>",
    ].join("\n");
  },
};
