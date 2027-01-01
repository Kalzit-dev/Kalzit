import { attrs } from "./options";
import type { ExampleSpec } from "./types";

export const TOOLBAR_TEXT = {
  en: { actions: "Actions", create: "Create" },
  de: { actions: "Aktionen", create: "Erstellen" },
};

/** The menu opens inside the frame, under its button; the frame has room for it. */
export const spec: ExampleSpec = {
  height: 340,
  align: "start",
  options: [
    {
      id: "appearance",
      label: { en: "Appearance", de: "Aussehen" },
      values: [{ value: "icon" }, { value: "button" }],
      default: "icon",
    },
  ],
  imports: { ToolbarMenu: ["ToolbarMenu"] },
  code: (values, locale) => {
    const text = TOOLBAR_TEXT[locale];
    return values.appearance === "button"
      ? `<ToolbarMenu${attrs({ label: text.create, icon: "plus", text: text.create, appearance: "button" })} entries={entries} />`
      : `<ToolbarMenu${attrs({ label: text.actions, icon: "more" })} entries={entries} />`;
  },
};
