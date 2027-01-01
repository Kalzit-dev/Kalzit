import type { ExampleSpec } from "./types";

export const AVATAR_ROW_TEXT = {
  en: { label: "6 people are here", edits: "editing since 14:02", watches: "watching since 13:40" },
  de: {
    label: "6 Personen sind hier",
    edits: "bearbeitet seit 14:02",
    watches: "sieht zu seit 13:40",
  },
};

export const spec: ExampleSpec = {
  height: 136,
  options: [
    {
      id: "shown",
      label: { en: "Shown", de: "Gezeigt" },
      values: [{ value: "2" }, { value: "3" }, { value: "5" }],
      default: "3",
    },
  ],
  imports: { AvatarRow: ["AvatarRow"] },
  code: (values, locale) =>
    `<AvatarRow label="${AVATAR_ROW_TEXT[locale].label}" people={people} shown={${values.shown ?? "3"}} open={open} onOpen={openList} />`,
};
