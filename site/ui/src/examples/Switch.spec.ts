import { onOff } from "./options";
import type { ExampleSpec } from "./types";

export const SWITCH_TEXT = {
  en: { label: "Show weekends" },
  de: { label: "Wochenenden zeigen" },
};

export const spec: ExampleSpec = {
  height: 100,
  options: [
    onOff("checked", { en: "Value", de: "Wert" }, true),
    onOff("disabled", { en: "Disabled", de: "Deaktiviert" }),
  ],
  imports: { Switch: ["Switch"] },
  code: (values, locale) =>
    [
      `<span id="weekends">${SWITCH_TEXT[locale].label}</span>`,
      `<Switch aria-labelledby="weekends" checked={${values.checked === "on"}} onChange={toggle}${values.disabled === "on" ? " disabled" : ""} />`,
    ].join("\n"),
};
