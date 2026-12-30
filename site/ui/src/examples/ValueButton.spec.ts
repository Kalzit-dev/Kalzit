import { attrs, oneOf, onOff, WORDS } from "./options";
import type { ExampleSpec } from "./types";

export const VALUE_BUTTON_TEXT = {
  en: { name: "checkout-api", value: "eu-central" },
  de: { name: "checkout-api", value: "eu-central" },
};

export const spec: ExampleSpec = {
  height: 100,
  options: [
    oneOf("look", WORDS.look, "name", "value"),
    onOff("strong", { en: "Strong", de: "Kräftig" }),
    onOff("mono", { en: "Mono", de: "Mono" }),
    onOff("pressed", { en: "Selected", de: "Ausgewählt" }),
  ],
  imports: { ValueButton: ["ValueButton"] },
  code: (values, locale) => {
    const text = VALUE_BUTTON_TEXT[locale];
    const look = values.look === "value" ? "value" : null;
    return `<ValueButton${attrs({
      look,
      strong: values.strong === "on",
      mono: values.mono === "on",
      target: "line",
    })}${values.pressed === "on" ? " pressed={chosen}" : ""} onClick={open}>${look === null ? text.name : text.value}</ValueButton>`;
  },
};
