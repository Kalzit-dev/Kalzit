import { attrs, onOff } from "./options";
import type { ExampleSpec } from "./types";

export const FIELD_TEXT = {
  en: {
    label: "Port",
    hint: "The port the server listens on.",
    error: "Enter a number from 1 to 65535.",
  },
  de: {
    label: "Port",
    hint: "Der Port, auf dem der Server lauscht.",
    error: "Gib eine Zahl von 1 bis 65535 ein.",
  },
};

export const spec: ExampleSpec = {
  height: 160,
  align: "start",
  options: [
    onOff("hint", { en: "Hint", de: "Hinweis" }, true),
    onOff("error", { en: "Error", de: "Fehler" }),
    onOff("required", { en: "Required", de: "Pflicht" }),
  ],
  imports: { Field: ["Field", "Input"] },
  code: (values, locale) => {
    const text = FIELD_TEXT[locale];
    return [
      `<Field${attrs({
        label: text.label,
        hint: values.hint === "on" ? text.hint : null,
        error: values.error === "on" ? text.error : null,
        required: values.required === "on",
      })}>`,
      '  <Input inputMode="numeric" defaultValue="8080" />',
      "</Field>",
    ].join("\n");
  },
};
