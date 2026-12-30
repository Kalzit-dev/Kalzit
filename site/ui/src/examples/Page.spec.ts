import { attrs, onOff } from "./options";
import type { ExampleSpec } from "./types";

export const PAGE_TEXT = {
  en: {
    title: "Data sources",
    lead: "Where Kalzit reads data from. Viewers see only those their dashboards use.",
    add: "Add data source",
    body: "The list of data sources stands here.",
  },
  de: {
    title: "Datenquellen",
    lead: "Woher Kalzit Daten liest. Betrachter sehen nur die, die ihre Dashboards nutzen.",
    add: "Datenquelle hinzufügen",
    body: "Hier steht die Liste der Datenquellen.",
  },
};

export const spec: ExampleSpec = {
  height: 200,
  align: "stretch",
  options: [onOff("lead", { en: "Lead", de: "Einleitung" }, true)],
  imports: { Page: ["Page", "PageActions"] },
  code: (values, locale) => {
    const text = PAGE_TEXT[locale];
    return [
      `<Page${attrs({ title: text.title, lead: values.lead === "on" ? text.lead : null })}>`,
      "  <PageActions>",
      `    <Button variant="primary" icon="plus">${text.add}</Button>`,
      "  </PageActions>",
      "  <List …>…</List>",
      "</Page>",
    ].join("\n");
  },
};
