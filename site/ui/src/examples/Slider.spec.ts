import { oneOf, onOff, WORDS } from "./options";
import type { ExampleSpec } from "./types";

export const SLIDER_TEXT = {
  en: { label: "Point size", days: "Day", day: (day: number) => `June ${day}` },
  de: { label: "Punktgröße", days: "Tag", day: (day: number) => `${day}. Juni` },
};

export const spec: ExampleSpec = {
  height: 120,
  options: [
    oneOf(
      "kind",
      WORDS.kind,
      ["number", "a number", "eine Zahl"],
      ["words", "a value in words", "ein Wert in Worten"],
    ),
    onOff("disabled", WORDS.disabled),
  ],
  imports: { Slider: ["Slider"] },
  code: (values, locale) => {
    const text = SLIDER_TEXT[locale];
    const off = values.disabled === "on" ? " disabled" : "";
    return values.kind === "words"
      ? `<Field label="${text.days}">\n  <Slider min={1} max={30} value={day} valueText={dayText(day)} onChange={setDay}${off} />\n</Field>`
      : `<Field label="${text.label}">\n  <Slider min={1} max={8} value={size} onChange={setSize}${off} />\n</Field>`;
  },
};
