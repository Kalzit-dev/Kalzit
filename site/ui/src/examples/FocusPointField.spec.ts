import { onOff, WORDS } from "./options";
import type { ExampleSpec } from "./types";

export const FOCUS_TEXT = {
  en: {
    area: (x: number, y: number) =>
      `Focus point ${x} % from the left, ${y} % from the top. Arrow keys move it.`,
    numbers: "Focus point in percent",
    x: "From the left",
    y: "From the top",
  },
  de: {
    area: (x: number, y: number) =>
      `Schwerpunkt ${x} % von links, ${y} % von oben. Pfeiltasten bewegen ihn.`,
    numbers: "Schwerpunkt in Prozent",
    x: "Von links",
    y: "Von oben",
  },
};

export const spec: ExampleSpec = {
  height: 380,
  align: "stretch",
  options: [onOff("disabled", WORDS.disabled)],
  imports: { FocusPointField: ["FocusPointField"] },
  code: (values, locale) => {
    const text = FOCUS_TEXT[locale];
    return [
      "<FocusPointField",
      "  src={picture}",
      "  value={point}",
      "  areaLabel={position}",
      `  numbersLabel="${text.numbers}"`,
      `  xLabel="${text.x}"`,
      `  yLabel="${text.y}"`,
      "  onChange={setPoint}",
      ...(values.disabled === "on" ? ["  disabled"] : []),
      "/>",
    ].join("\n");
  },
};
