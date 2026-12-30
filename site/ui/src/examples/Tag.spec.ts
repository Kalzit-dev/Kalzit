import type { ExampleSpec } from "./types";

export const TAG_TEXT = {
  en: { value: "region = eu", remove: "Remove filter region = eu" },
  de: { value: "region = eu", remove: "Filter region = eu entfernen" },
};

export const spec: ExampleSpec = {
  height: 100,
  options: [
    {
      id: "kind",
      label: { en: "Kind", de: "Art" },
      values: [
        { value: "plain", label: { en: "plain", de: "einfach" } },
        { value: "mono" },
        { value: "remove", label: { en: "removable", de: "entfernbar" } },
        { value: "toggle", label: { en: "toggle", de: "umschaltbar" } },
      ],
      default: "plain",
    },
  ],
  imports: { Tag: ["Tag"] },
  code: (values, locale) => {
    const text = TAG_TEXT[locale];
    switch (values.kind) {
      case "mono":
        return `<Tag mono>${text.value}</Tag>`;
      case "remove":
        return `<Tag mono onRemove={remove} removeLabel="${text.remove}">${text.value}</Tag>`;
      case "toggle":
        return `<Tag mono selected={chosen} onToggle={setChosen}>${text.value}</Tag>`;
      default:
        return `<Tag>${text.value}</Tag>`;
    }
  },
};
