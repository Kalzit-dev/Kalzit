import { attrs } from "./options";
import type { ExampleSpec } from "./types";

export const CUT_TEXT = {
  en: "Revenue by region and product line, last 30 days, refunds taken off, in euros",
  de: "Umsatz je Region und Produktlinie, letzte 30 Tage, Erstattungen abgezogen, in Euro",
};

export const spec: ExampleSpec = {
  height: 88,
  options: [
    {
      id: "width",
      label: { en: "Column", de: "Spalte" },
      values: [
        { value: "narrow", label: { en: "narrow", de: "schmal" } },
        { value: "wide", label: { en: "wide", de: "breit" } },
      ],
      default: "narrow",
    },
  ],
  imports: { CutText: ["CutText"] },
  code: (_values, locale) => `<CutText className="truncate"${attrs({ text: CUT_TEXT[locale] })} />`,
};
