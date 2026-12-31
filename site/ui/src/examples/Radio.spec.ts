import { attrs, oneOf, onOff, WORDS } from "./options";
import type { ExampleSpec } from "./types";

export const RADIO_TEXT = {
  en: {
    label: "Export as",
    csv: "CSV",
    csvText: "The rows, for a spreadsheet",
    csvDetail: "1,200 rows",
    png: "Picture",
    pngText: "The panel as it looks now",
    hint: "The file is saved by your browser.",
    error: "Choose a format.",
  },
  de: {
    label: "Exportieren als",
    csv: "CSV",
    csvText: "Die Zeilen, für eine Tabellenkalkulation",
    csvDetail: "1.200 Zeilen",
    png: "Bild",
    pngText: "Das Panel, wie es jetzt aussieht",
    hint: "Dein Browser speichert die Datei.",
    error: "Wähle ein Format.",
  },
};

export const spec: ExampleSpec = {
  height: 210,
  options: [
    oneOf("layout", WORDS.layout, "stack", "row"),
    onOff("hint", WORDS.hint),
    onOff("error", WORDS.error),
  ],
  imports: { Radio: ["RadioGroup", "Radio"] },
  code: (values, locale) => {
    const text = RADIO_TEXT[locale];
    const row = values.layout === "row";
    return [
      `<RadioGroup${attrs({
        label: text.label,
        layout: row ? "row" : null,
        hint: values.hint === "on" ? text.hint : null,
        error: values.error === "on" ? text.error : null,
      })} value={format} onChange={setFormat}>`,
      `  <Radio${attrs({ value: "csv", label: text.csv, description: row ? null : text.csvText, detail: row ? null : text.csvDetail })} />`,
      `  <Radio${attrs({ value: "png", label: text.png, description: row ? null : text.pngText })} />`,
      "</RadioGroup>",
    ].join("\n");
  },
};
