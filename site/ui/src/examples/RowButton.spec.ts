import { attrs, oneOf, onOff, WORDS } from "./options";
import type { ExampleSpec } from "./types";

export const ROW_BUTTON_TEXT = {
  en: {
    first: "Requests per minute",
    second: "Errors by service",
    meta: "Prometheus, 5 min ago",
    count: { first: "1,204", second: "38" },
    remove: "Remove from the list",
  },
  de: {
    first: "Anfragen pro Minute",
    second: "Fehler je Dienst",
    meta: "Prometheus, vor 5 min",
    count: { first: "1.204", second: "38" },
    remove: "Aus der Liste nehmen",
  },
};

export const spec: ExampleSpec = {
  height: 190,
  align: "stretch",
  options: [
    oneOf("layout", WORDS.layout, "line", "stack", "entry"),
    onOff("disabled", { en: "First row disabled", de: "Erste Zeile deaktiviert" }),
  ],
  imports: { RowButton: ["RowButton"] },
  code: (values, locale) => {
    const text = ROW_BUTTON_TEXT[locale];
    const layout = values.layout === "line" ? null : (values.layout ?? null);
    const head = `<RowButton${attrs({ layout, disabled: values.disabled === "on" })}`;
    return layout === "entry"
      ? `${head} detail="${text.count.first}" pressed={chosen === "requests"} onClick={choose}>\n  ${text.first}\n</RowButton>`
      : `${head} pressed={chosen === "requests"} onClick={load}>\n  <span>${text.first}</span> <span>${text.meta}</span>\n</RowButton>`;
  },
};
