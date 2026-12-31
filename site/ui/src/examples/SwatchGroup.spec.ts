import { attrs, onOff } from "./options";
import type { ExampleSpec } from "./types";

export const SWATCH_TEXT = {
  en: { label: "Color", names: ["Blue", "Green", "Orange"], own: "Own color…" },
  de: { label: "Farbe", names: ["Blau", "Grün", "Orange"], own: "Eigene Farbe…" },
};

export const spec: ExampleSpec = {
  height: 120,
  options: [
    onOff("compact", { en: "Compact", de: "Eng" }),
    onOff("action", { en: "With an action", de: "Mit einer Aktion" }),
  ],
  imports: { SwatchGroup: ["SwatchGroup"] },
  code: (values, locale) => {
    const text = SWATCH_TEXT[locale];
    const action =
      values.action === "on"
        ? ` action={<Button size="small" onClick={openPicker}>${text.own}</Button>}`
        : "";
    return `<SwatchGroup${attrs({ label: text.label, compact: values.compact === "on" })} value={color} onChange={setColor} options={colors}${action} />`;
  },
};
