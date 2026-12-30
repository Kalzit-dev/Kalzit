import { attrs, onOff } from "./options";
import type { ExampleSpec } from "./types";

export const PAGINATION_TEXT = {
  en: { label: "Audit log" },
  de: { label: "Audit-Log" },
};

export const PAGE_COUNT = 14;

export const spec: ExampleSpec = {
  height: 88,
  options: [
    onOff("total", { en: "Page count", de: "Seitenzahl" }, true),
    onOff("disabled", { en: "Loading", de: "Lädt" }),
  ],
  imports: { Pagination: ["Pagination"] },
  code: (values, locale) =>
    [
      "<Pagination",
      `  page={page}${values.total === "on" ? ` pageCount={${PAGE_COUNT}}` : " hasNext={hasNext}"}`,
      `  onPrevious={previous} onNext={next}${attrs({ label: PAGINATION_TEXT[locale].label, disabled: values.disabled === "on" })}`,
      "/>",
    ].join("\n"),
};
