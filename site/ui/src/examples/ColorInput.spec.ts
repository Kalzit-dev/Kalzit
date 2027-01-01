import { attrs, oneOf, onOff, WORDS } from "./options";
import type { ExampleSpec } from "./types";

export const COLOR_TEXT = {
  en: { picker: "Pick a color", hex: "Hex value" },
  de: { picker: "Farbe wählen", hex: "Hex-Wert" },
};

export const spec: ExampleSpec = {
  height: 140,
  options: [
    oneOf(
      "value",
      { en: "Value", de: "Wert" },
      ["color", "a color", "eine Farbe"],
      ["none", "none yet", "noch keiner"],
    ),
    onOff("labelled", { en: "Both labels", de: "Beide Labels" }),
    onOff("disabled", WORDS.disabled),
  ],
  imports: { ColorInput: ["ColorInput"] },
  code: (values, locale) => {
    const text = COLOR_TEXT[locale];
    return `<ColorInput${attrs({
      labelled: values.labelled === "on",
      pickerLabel: text.picker,
      hexLabel: text.hex,
      disabled: values.disabled === "on",
    })} value={color} onChange={setColor} />`;
  },
};
