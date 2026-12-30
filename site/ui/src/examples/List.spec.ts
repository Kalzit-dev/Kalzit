import { attrs } from "./options";
import type { ExampleSpec } from "./types";

export const LIST_TEXT = {
  en: {
    label: "Data sources",
    rows: [
      { title: "Orders", meta: "PostgreSQL", detail: "12 dashboards" },
      { title: "Supply chain", meta: "Neo4j", detail: "3 dashboards" },
      { title: "Metrics", meta: "Prometheus", detail: "28 dashboards" },
    ],
    edit: "Edit",
  },
  de: {
    label: "Datenquellen",
    rows: [
      { title: "Bestellungen", meta: "PostgreSQL", detail: "12 Dashboards" },
      { title: "Lieferkette", meta: "Neo4j", detail: "3 Dashboards" },
      { title: "Metriken", meta: "Prometheus", detail: "28 Dashboards" },
    ],
    edit: "Bearbeiten",
  },
};

export const spec: ExampleSpec = {
  height: 220,
  align: "stretch",
  options: [
    {
      id: "density",
      label: { en: "Density", de: "Dichte" },
      values: [{ value: "compact" }, { value: "comfortable" }],
      default: "compact",
    },
  ],
  imports: { List: ["List", "Row"] },
  code: (values, locale) => {
    const text = LIST_TEXT[locale];
    const row = text.rows[0];
    return [
      `<List${attrs({ label: text.label })}>`,
      "  <Row",
      `    title="${row?.title}" meta="${row?.meta}" detail="${row?.detail}"`,
      `    leading={<Icon name="dataSources" />}${attrs({ density: values.density === "comfortable" ? "comfortable" : null })}`,
      `    actions={<Button size="small">${text.edit}</Button>}`,
      "  />",
      "  …",
      "</List>",
    ].join("\n");
  },
};
