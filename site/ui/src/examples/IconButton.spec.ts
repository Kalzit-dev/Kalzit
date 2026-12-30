import { attrs, onOff, stateOf } from "./options";
import type { ExampleSpec } from "./types";

/** The icons of the example and the words that name them. */
export const ICON_WORDS: Record<string, { en: string; de: string }> = {
  edit: { en: "Edit", de: "Bearbeiten" },
  trash: { en: "Delete", de: "Löschen" },
  more: { en: "More", de: "Mehr" },
};

export const spec: ExampleSpec = {
  height: 120,
  options: [
    {
      id: "icon",
      label: { en: "Icon", de: "Icon" },
      values: [{ value: "edit" }, { value: "trash" }, { value: "more" }],
      default: "edit",
    },
    onOff("text", { en: "Text", de: "Text" }),
    stateOf("default", "hover", "focus", "disabled"),
  ],
  imports: { IconButton: ["IconButton"] },
  code: (values, locale) => {
    const icon = values.icon ?? "edit";
    const word = ICON_WORDS[icon]?.[locale] ?? "";
    return `<IconButton${attrs({
      icon,
      label: word,
      text: values.text === "on" ? word : null,
      disabled: values.state === "disabled",
    })} />`;
  },
};
