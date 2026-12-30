import { attrs } from "./options";
import type { ExampleSpec } from "./types";

export const TOOLBAR_TEXT = {
  en: {
    label: "Data sources",
    search: "Search name or kind",
    sort: "Sort",
    sorts: ["Name A–Z", "Name Z–A", "Last used"],
    test: "Test all",
  },
  de: {
    label: "Datenquellen",
    search: "Name oder Art suchen",
    sort: "Sortieren",
    sorts: ["Name A–Z", "Name Z–A", "Zuletzt verwendet"],
    test: "Alle testen",
  },
};

export const spec: ExampleSpec = {
  height: 120,
  align: "stretch",
  imports: { ListToolbar: ["ListToolbar", "ListSearch", "LabelledSelect", "ListToolbarEnd"] },
  code: (_values, locale) => {
    const text = TOOLBAR_TEXT[locale];
    return [
      `<ListToolbar${attrs({ label: text.label })}>`,
      `  <ListSearch${attrs({ label: text.search })} value={query} onChange={setQuery} />`,
      `  <LabelledSelect${attrs({ label: text.sort })} value={sort} onChange={setSort}>`,
      `    <option value="name">${text.sorts[0]}</option>`,
      "    …",
      "  </LabelledSelect>",
      "  <ListToolbarEnd>",
      `    <Button>${text.test}</Button>`,
      "  </ListToolbarEnd>",
      "</ListToolbar>",
    ].join("\n");
  },
};
