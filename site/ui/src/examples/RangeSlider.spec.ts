import { onOff, WORDS } from "./options";
import type { ExampleSpec } from "./types";

export const RANGE_TEXT = {
  en: { low: "From", high: "To", between: (low: number, high: number) => `${low} to ${high} ms` },
  de: { low: "Von", high: "Bis", between: (low: number, high: number) => `${low} bis ${high} ms` },
};

export const spec: ExampleSpec = {
  height: 120,
  align: "stretch",
  options: [onOff("disabled", WORDS.disabled)],
  imports: { RangeSlider: ["RangeSlider"] },
  code: (values, locale) => {
    const text = RANGE_TEXT[locale];
    return [
      "<RangeSlider",
      "  min={0}",
      "  max={500}",
      `  low={{ value: from, label: "${text.low}" }}`,
      `  high={{ value: to, label: "${text.high}" }}`,
      "  onLow={setFrom}",
      "  onHigh={setTo}",
      ...(values.disabled === "on" ? ["  disabled"] : []),
      "/>",
    ].join("\n");
  },
};
