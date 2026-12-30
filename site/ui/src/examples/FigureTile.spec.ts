import { attrs, onOff } from "./options";
import type { ExampleSpec } from "./types";

export const FIGURE_TEXT = {
  en: {
    label: "Shares",
    tiles: [
      { label: "Active links", value: "14", note: "3 public" },
      { label: "Views this week", value: "1,208", note: "" },
      { label: "Expire soon", value: "2", note: "within 7 days" },
    ],
  },
  de: {
    label: "Freigaben",
    tiles: [
      { label: "Aktive Links", value: "14", note: "3 öffentlich" },
      { label: "Aufrufe diese Woche", value: "1.208", note: "" },
      { label: "Laufen bald ab", value: "2", note: "in 7 Tagen" },
    ],
  },
};

export const spec: ExampleSpec = {
  height: 160,
  align: "stretch",
  options: [onOff("notes", { en: "Notes", de: "Notizen" }, true)],
  imports: { FigureTile: ["FigureTiles", "FigureTile"] },
  code: (values, locale) => {
    const text = FIGURE_TEXT[locale];
    const tile = text.tiles[0];
    return [
      `<FigureTiles${attrs({ label: text.label })}>`,
      `  <FigureTile${attrs({ label: tile?.label, value: tile?.value, note: values.notes === "on" ? tile?.note : null })} />`,
      "  …",
      "</FigureTiles>",
    ].join("\n");
  },
};
