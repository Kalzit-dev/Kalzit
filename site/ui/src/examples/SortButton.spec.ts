import { attrs, oneOf } from "./options";
import type { ExampleSpec } from "./types";

export const SORT_TEXT = { en: { column: "Duration" }, de: { column: "Dauer" } };

export const spec: ExampleSpec = {
  height: 100,
  options: [
    oneOf("sort", { en: "Sorting", de: "Sortierung" }, "none", "ascending", "descending"),
    oneOf("mark", { en: "Mark", de: "Zeichen" }, "arrow", "chevron"),
  ],
  imports: { SortButton: ["SortButton"] },
  code: (values, locale) =>
    `<SortButton${attrs({
      sort: values.sort,
      mark: values.mark === "chevron" ? "chevron" : null,
      target: "pad",
    })} onClick={sortNext}>${SORT_TEXT[locale].column}</SortButton>`,
};
