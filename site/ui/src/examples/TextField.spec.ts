import { onOff } from "./options";
import type { ExampleSpec } from "./types";

export const TEXT_FIELD_TEXT = {
  en: {
    label: "Title",
    value: "Service health",
    hint: "Up to 80 characters.",
    error: "A dashboard with this title exists already.",
  },
  de: {
    label: "Titel",
    value: "Zustand der Dienste",
    hint: "Bis zu 80 Zeichen.",
    error: "Ein Dashboard mit diesem Titel gibt es schon.",
  },
};

export const spec: ExampleSpec = {
  height: 160,
  align: "start",
  options: [
    onOff("hint", { en: "Hint", de: "Hinweis" }, true),
    onOff("error", { en: "Error", de: "Fehler" }),
    onOff("mono", { en: "Monospace", de: "Festbreite" }),
  ],
  imports: { TextField: ["TextField"] },
  code: (values, locale) => {
    const text = TEXT_FIELD_TEXT[locale];
    return [
      "<TextField",
      `  label="${text.label}"`,
      "  value={title}",
      "  onValueChange={setTitle}",
      ...(values.hint === "on" ? [`  hint="${text.hint}"`] : []),
      ...(values.error === "on" ? [`  error="${text.error}"`] : []),
      ...(values.mono === "on" ? ["  mono"] : []),
      "/>",
    ].join("\n");
  },
};
