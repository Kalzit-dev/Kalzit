import type { ExampleSpec } from "./types";

export const MENU_TEXT = { en: { label: "Row actions" }, de: { label: "Aktionen der Zeile" } };

/** A menu drawn in place, as the gallery shows it; in the app it opens from a button. */
export const spec: ExampleSpec = {
  height: 360,
  align: "start",
  imports: { Menu: ["Menu", "MenuEntries"] },
  code: (_values, locale) =>
    [
      `<Menu label="${MENU_TEXT[locale].label}">`,
      "  <MenuEntries entries={entries} onChosen={close} />",
      "</Menu>",
    ].join("\n"),
};
