/**
 * The addresses of the site (board UiSite, frame 1): English at the root, German under /de/. A
 * page has one id and an address per language; the language switch leads to the same page in the
 * other language, never to the start page.
 */
export const LOCALES = ["en", "de"] as const;
export type Locale = (typeof LOCALES)[number];

/** The pages the site has, by id. Pages per component, foundation and pattern join with their PRs. */
const PAGES = {
  home: { en: "/", de: "/de/" },
  "getting-started": { en: "/getting-started/", de: "/de/erste-schritte/" },
  components: { en: "/components/", de: "/de/komponenten/" },
  // The 404 page has no address of its own; its language link leads to the start page.
  "not-found": { en: "/", de: "/de/" },
} as const satisfies Record<string, Record<Locale, string>>;

export type StaticPageId = keyof typeof PAGES;
/** A component page: `component:<slug>`. */
export type ComponentPageId = `component:${string}`;
export type PageId = StaticPageId | ComponentPageId;

export function isLocale(value: unknown): value is Locale {
  return (LOCALES as readonly unknown[]).includes(value);
}

/** The address of a page in a language. */
export function pathFor(page: PageId, locale: Locale): string {
  if (page.startsWith("component:")) {
    const slug = page.slice("component:".length);
    return locale === "en" ? `/components/${slug}/` : `/de/komponenten/${slug}/`;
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
