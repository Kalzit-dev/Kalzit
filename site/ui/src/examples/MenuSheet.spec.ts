import type { ExampleSpec } from "./types";

export const MENU_SHEET_TEXT = { en: { label: "More actions" }, de: { label: "Weitere Aktionen" } };

/** The sheet comes in over the example's own page, never over the documentation. */
export const spec: ExampleSpec = {
  height: 420,
  imports: { MenuSheet: ["MenuSheet"] },
  code: (_values, locale) =>
    `<MenuSheet label="${MENU_SHEET_TEXT[locale].label}" icon="more" entries={entries} />`,
};
