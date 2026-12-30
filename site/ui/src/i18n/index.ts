import { de } from "./de";
import { en, type SiteText } from "./en";
import type { Locale } from "./routes";

const CATALOGS: Record<Locale, SiteText> = { en, de };

/** The site's texts in a language. */
export function t(locale: Locale): SiteText {
  return CATALOGS[locale];
}

/** Fills `{name}` placeholders. */
export function fill(text: string, params: Readonly<Record<string, string | number>>): string {
  return text.replace(/\{(\w+)\}/g, (whole, name: string) =>
    params[name] === undefined ? whole : String(params[name]),
  );
}
