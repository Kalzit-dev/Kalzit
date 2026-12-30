import { attrs } from "./options";
import type { ExampleSpec } from "./types";

export const TOGGLETIP_TEXT = {
  en: {
    title: "Revenue by region",
    label: "About revenue by region",
    text: "Orders of the last 30 days, summed per region. Refunds are taken off.",
  },
  de: {
    title: "Umsatz je Region",
    label: "Über Umsatz je Region",
    text: "Bestellungen der letzten 30 Tage, je Region summiert. Erstattungen sind abgezogen.",
  },
};

export const spec: ExampleSpec = {
  height: 160,
  align: "start",
  options: [
    {
      id: "align",
      cases: false,
      label: { en: "Align", de: "Ausrichtung" },
      values: [{ value: "start" }, { value: "end" }],
      default: "start",
    },
  ],
  imports: { Toggletip: ["Toggletip"] },
  code: (values, locale) =>
    [
      `<Toggletip${attrs({ label: TOGGLETIP_TEXT[locale].label, align: values.align === "end" ? "end" : null })}>`,
      `  ${TOGGLETIP_TEXT[locale].text}`,
      "</Toggletip>",
    ].join("\n"),
};
