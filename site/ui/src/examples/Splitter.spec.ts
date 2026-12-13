import { attrs } from "./options";
import type { ExampleSpec } from "./types";

export const SPLITTER_TEXT = {
  en: { label: "Resize the options pane", options: "Options", preview: "Preview" },
  de: { label: "Größe des Optionsbereichs ändern", options: "Optionen", preview: "Vorschau" },
};

export const SPLIT = { start: 200, min: 120, max: 360 };

export const spec: ExampleSpec = {
  height: 180,
  align: "stretch",
  imports: { Splitter: ["Splitter"] },
  code: (_values, locale) =>
    [
      `<Splitter orientation="vertical"${attrs({ label: SPLITTER_TEXT[locale].label })} controls="options"`,
      `  value={width} min={${SPLIT.min}} max={${SPLIT.max}} direction={-1}`,
      "  onPreview={setPaneWidth} onChange={setWidth} />",
    ].join("\n"),
};
