import { t } from "../i18n";
import { type Locale, type PageId, pathFor } from "../i18n/routes";
import { GROUPS, slugOf } from "./groups";
import { componentPages } from "./pages";

/** One link of the navigation; `children` are the component groups below "Components". */
export interface NavItem {
  label: string;
  href: string;
  current: boolean;
  /** A group heading's entries: the component pages, or names whose page follows. */
  groups?: readonly NavGroup[];
}

export interface NavGroup {
  title: string;
  entries: readonly { label: string; href: string | null; current: boolean }[];
}

/**
 * The sections of the site in the order of the header (board UiSite, frame 1). A section joins
 * the list with the pull request that builds it, so no link leads nowhere.
 */
const SECTIONS = [
  { page: "getting-started", label: "gettingStarted" },
  { page: "components", label: "components" },
] as const satisfies readonly { page: PageId; label: keyof ReturnType<typeof t>["nav"] }[];

/** The section a page belongs to: the component pages belong to "Components". */
export function sectionOf(page: PageId): PageId {
  return page.startsWith("component:") ? "components" : page;
}

/** The navigation for a page in a language. */
export function navFor(locale: Locale, page: PageId): NavItem[] {
  const text = t(locale);
  const pages = new Set(componentPages());
  return SECTIONS.map((section) => {
    const item: NavItem = {
      label: text.nav[section.label],
      href: pathFor(section.page, locale),
      current: sectionOf(page) === section.page,
    };
    if (section.page === "components") {
      item.groups = GROUPS.map((group) => ({
        title: group.title[locale],
        entries: group.files.map((file) => {
          const id: PageId = `component:${slugOf(file)}`;
          return {
            label: file,
            href: pages.has(file) ? pathFor(id, locale) : null,
            current: page === id,
          };
        }),
      }));
    }
    return item;
  });
}
