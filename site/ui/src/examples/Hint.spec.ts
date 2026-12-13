import type { ExampleSpec } from "./types";

export const HINT_TEXT = {
  en: "Changes apply to everyone in this organization.",
  de: "Änderungen gelten für alle in dieser Organisation.",
};

export const spec: ExampleSpec = {
  height: 88,
  imports: { Hint: ["Hint"] },
  code: (_values, locale) => `<Hint>${HINT_TEXT[locale]}</Hint>`,
};
