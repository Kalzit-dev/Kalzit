/**
 * The addresses of the site (board UiSite, frame 1): English at the root, German under /de/. A
 * page has one id and an address per language; the language switch leads to the same page in the
 * other language, never to the start page.
 */
export const LOCALES = ["en", "de"] as const;
export type Locale = (typeof LOCALES)[number];

/** The pages the site has, by id. */
const PAGES = {
  home: { en: "/", de: "/de/" },
  "getting-started": { en: "/getting-started/", de: "/de/erste-schritte/" },
  foundations: { en: "/foundations/", de: "/de/grundlagen/" },
  components: { en: "/components/", de: "/de/komponenten/" },
  patterns: { en: "/patterns/", de: "/de/muster/" },
  accessibility: { en: "/accessibility/", de: "/de/barrierefreiheit/" },
  changes: { en: "/changelog/", de: "/de/aenderungen/" },
  // The 404 page has no address of its own; its language link leads to the start page.
  "not-found": { en: "/", de: "/de/" },
} as const satisfies Record<string, Record<Locale, string>>;

/** The six foundations pages (board UiSite, frames 1 and 7) and their address names. */
export const FOUNDATIONS = {
  tokens: { en: "tokens", de: "tokens" },
  colors: { en: "colors", de: "farben" },
  type: { en: "type", de: "schrift" },
  spacing: { en: "spacing", de: "abstaende" },
  motion: { en: "motion", de: "bewegung" },
  icons: { en: "icons", de: "icons" },
} as const satisfies Record<string, Record<Locale, string>>;
export type FoundationId = keyof typeof FOUNDATIONS;
export const FOUNDATION_IDS = Object.keys(FOUNDATIONS) as FoundationId[];

/** The five pattern pages (board UiSite, frames 1 and 8) and their address names. */
export const PATTERNS = {
  forms: { en: "forms", de: "formulare" },
  dialogs: { en: "dialogs", de: "dialoge" },
  "page-actions": { en: "page-actions", de: "aktionen-im-seitenkopf" },
  "empty-states": { en: "empty-states", de: "leere-zustaende" },
  errors: { en: "errors", de: "fehler" },
} as const satisfies Record<string, Record<Locale, string>>;
export type PatternId = keyof typeof PATTERNS;
export const PATTERN_IDS = Object.keys(PATTERNS) as PatternId[];

export type StaticPageId = keyof typeof PAGES;
/** A component page: `component:<slug>`. */
export type ComponentPageId = `component:${string}`;
/** A foundations page: `foundation:<id>`. */
export type FoundationPageId = `foundation:${FoundationId}`;
/** A pattern page: `pattern:<id>`. */
export type PatternPageId = `pattern:${PatternId}`;
export type PageId = StaticPageId | ComponentPageId | FoundationPageId | PatternPageId;

export function isLocale(value: unknown): value is Locale {
  return (LOCALES as readonly unknown[]).includes(value);
}

/** The address of a page in a language. */
export function pathFor(page: PageId, locale: Locale): string {
  if (page.startsWith("component:")) {
    const slug = page.slice("component:".length);
    return locale === "en" ? `/components/${slug}/` : `/de/komponenten/${slug}/`;
  }
  if (page.startsWith("foundation:")) {
    const id = page.slice("foundation:".length) as FoundationId;
    return `${PAGES.foundations[locale]}${FOUNDATIONS[id][locale]}/`;
  }
  if (page.startsWith("pattern:")) {
    const id = page.slice("pattern:".length) as PatternId;
    return `${PAGES.patterns[locale]}${PATTERNS[id][locale]}/`;
  }
  return PAGES[page as StaticPageId][locale];
}

/** The language of an address: German under /de/, English everywhere else. */
export function localeOfPath(path: string): Locale {
  return path === "/de" || path.startsWith("/de/") ? "de" : "en";
}

/** The other language. */
export function otherLocale(locale: Locale): Locale {
  return locale === "en" ? "de" : "en";
}
