import { attrs, onOff } from "./options";
import type { ExampleSpec } from "./types";

export const DISCLOSURE_TEXT = {
  en: {
    summary: "Advanced options",
    timeout: "Timeout",
    rows: "Largest number of rows",
  },
  de: {
    summary: "Erweiterte Optionen",
    timeout: "Zeitlimit",
    rows: "Größte Zahl an Zeilen",
  },
};

export const spec: ExampleSpec = {
  height: 220,
  align: "start",
  options: [onOff("open", { en: "Open", de: "Offen" })],
  imports: { Disclosure: ["Disclosure"] },
  code: (values, locale) =>
    [
      `<Disclosure${attrs({ summary: DISCLOSURE_TEXT[locale].summary, defaultOpen: values.open === "on" })}>`,
      "  …",
      "</Disclosure>",
    ].join("\n"),
};
