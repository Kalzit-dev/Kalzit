import type { ExampleSpec } from "./types";

export const TOOLBAR_ROW_TEXT = {
  en: {
    label: "Query",
    more: "More",
    source: "Data source",
    saved: "Saved 6 min ago",
    history: "History",
    copy: "Copy link",
    run: "Run",
    save: "Save as dashboard",
    saveShort: "Save",
  },
  de: {
    label: "Abfrage",
    more: "Mehr",
    source: "Datenquelle",
    saved: "Vor 6 min gespeichert",
    history: "Verlauf",
    copy: "Link kopieren",
    run: "Ausführen",
    save: "Als Dashboard speichern",
    saveShort: "Speichern",
  },
};

export const spec: ExampleSpec = {
  height: 220,
  align: "stretch",
  imports: { Toolbar: ["Toolbar", "ToolbarGroup", "ToolbarItem", "ToolbarDivider"] },
  code: (_values, locale) => {
    const text = TOOLBAR_ROW_TEXT[locale];
    return [
      `<Toolbar label="${text.label}" moreLabel="${text.more}">`,
      "  <ToolbarGroup>",
      "    <ToolbarItem shrink>…</ToolbarItem>",
      `    <ToolbarItem fold={1}>${text.saved}</ToolbarItem>`,
      "  </ToolbarGroup>",
      '  <ToolbarGroup align="end">',
      "    <ToolbarItem fold={2} menuEntry={history}>…</ToolbarItem>",
      "    <ToolbarDivider />",
      "    <ToolbarItem shortFrom={3}>",
      `      {(short) => <Button>{short ? "${text.saveShort}" : "${text.save}"}</Button>}`,
      "    </ToolbarItem>",
      `    <Button variant="primary">${text.run}</Button>`,
      "  </ToolbarGroup>",
      "</Toolbar>",
    ].join("\n");
  },
};
