import { attrs, oneOf } from "./options";
import type { ExampleSpec } from "./types";

export const PAGED_TEXT = {
  en: {
    label: "Owner",
    any: "Anyone",
    error: "The people could not be loaded.",
    first: ["Ada Novak", "Ben Fischer"],
    next: ["Cleo Martin", "Dana Weber"],
  },
  de: {
    label: "Inhaber",
    any: "Alle",
    error: "Die Personen konnten nicht geladen werden.",
    first: ["Ada Novak", "Ben Fischer"],
    next: ["Cleo Martin", "Dana Weber"],
  },
};

export const spec: ExampleSpec = {
  height: 300,
  align: "start",
  options: [
    oneOf(
      "state",
      { en: "State", de: "Zustand" },
      ["loaded", "Loaded", "Geladen"],
      ["loading", "Loading", "Lädt"],
      ["error", "Failed", "Fehlgeschlagen"],
    ),
  ],
  imports: { PagedSelect: ["PagedSelect"] },
  code: (values, locale) => {
    const text = PAGED_TEXT[locale];
    return `<PagedSelect${attrs({
      label: text.label,
      anyLabel: text.any,
      error: values.state === "error" ? text.error : null,
    })} value={owner} onChange={setOwner} options={people} hasMore={hasMore} loadingMore={loadingMore} onMore={loadMore} onRetry={retry} />`;
  },
};
