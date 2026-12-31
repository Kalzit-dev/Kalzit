import { attrs, onOff } from "./options";
import type { ExampleSpec } from "./types";

export const FILTER_POPOVER_TEXT = {
  en: { label: "Time range", all: "All", week: "Last 7 days", month: "Last 30 days" },
  de: { label: "Zeitraum", all: "Alle", week: "Letzte 7 Tage", month: "Letzte 30 Tage" },
};

export const spec: ExampleSpec = {
  height: 260,
  align: "start",
  options: [onOff("value", { en: "With a value", de: "Mit einem Wert" }, true)],
  imports: { FilterPopover: ["FilterPopover"] },
  code: (values, locale) => {
    const text = FILTER_POPOVER_TEXT[locale];
    return [
      `<FilterPopover${attrs({ label: text.label, value: values.value === "on" ? text.week : null })}>`,
      `  <RadioGroup label="${text.label}" hideLabel value={days} onChange={setDays}>…</RadioGroup>`,
      "</FilterPopover>",
    ].join("\n");
  },
};
