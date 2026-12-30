import { attrs, onOff } from "./options";
import type { ExampleSpec } from "./types";

export const PROGRESS_TEXT = {
  en: { label: "Downloading the backup" },
  de: { label: "Sicherung wird heruntergeladen" },
};

export const spec: ExampleSpec = {
  height: 88,
  align: "stretch",
  options: [onOff("known", { en: "Value known", de: "Wert bekannt" }, true)],
  imports: { Progress: ["Progress"] },
  code: (values, locale) =>
    `<Progress${values.known === "on" ? " value={40}" : ""}${attrs({ label: PROGRESS_TEXT[locale].label })} />`,
};
