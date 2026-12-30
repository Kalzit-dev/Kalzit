import type { ExampleSpec } from "./types";

export const STRIP_TEXT = {
  en: {
    rule: "Queue too long",
    parts: [
      "Fine from 14:00 to 14:50",
      "Pending from 14:50 to 15:05",
      "Firing from 15:05 to 15:40",
      "No data from 15:40 to 15:50",
      "Fine from 15:50 to 17:00",
    ],
  },
  de: {
    rule: "Warteschlange zu lang",
    parts: [
      "In Ordnung von 14:00 bis 14:50",
      "Wartet von 14:50 bis 15:05",
      "Feuert von 15:05 bis 15:40",
      "Keine Daten von 15:40 bis 15:50",
      "In Ordnung von 15:50 bis 17:00",
    ],
  },
};

export const spec: ExampleSpec = {
  height: 80,
  align: "stretch",
  imports: { StateStrip: ["StateStrip"] },
  code: (_values, locale) =>
    [
      "<StateStrip",
      "  from={start} to={end}",
      "  segments={[",
      `    { from: start, to: a, tone: "success", text: "${STRIP_TEXT[locale].parts[0]}" },`,
      `    { from: a, to: b, tone: "warning", text: "${STRIP_TEXT[locale].parts[1]}" },`,
      "    …",
      "  ]}",
      "/>",
    ].join("\n"),
};
