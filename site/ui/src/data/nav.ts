import { t } from "../i18n";
import { FOUNDATION_IDS, type Locale, PATTERN_IDS, type PageId, pathFor } from "../i18n/routes";
import { GROUPS, slugOf } from "./groups";

/** One link of the navigation; `groups` are the pages below a section. */
export interface NavItem {
  label: string;
  href: string;
  current: boolean;
  /** The pages of the section: the foundations, or the component pages by group. */
  groups?: readonly NavGroup[];
}

export interface NavGroup {
  /** The group's heading; null for a section whose pages need none. */
  title: string | null;
  entries: readonly { label: string; href: string; current: boolean }[];
}

/**
 * The sections of the site in the order of the header (board UiSite, frame 1). A section joins
 * the list with the pull request that builds it, so no link leads nowhere.
 */
const SECTIONS = [
  { page: "getting-started", label: "gettingStarted" },
  { page: "foundations", label: "foundations" },
  { page: "components", label: "components" },
  { page: "patterns", label: "patterns" },
  { page: "accessibility", label: "accessibility" },
  { page: "changes", label: "changes" },
] as const satisfies readonly { page: PageId; label: keyof ReturnType<typeof t>["nav"] }[];

/** The section a page belongs to: a component page to "Components", a foundation to "Foundations". */
export function sectionOf(page: PageId): PageId {
  if (page.startsWith("component:")) return "components";
  if (page.startsWith("foundation:")) return "foundations";
  if (page.startsWith("pattern:")) return "patterns";
  return page;
}

/** The navigation for a page in a language. */
export function navFor(locale: Locale, page: PageId): NavItem[] {
  const text = t(locale);
  return SECTIONS.map((section) => {
    const item: NavItem = {
      label: text.nav[section.label],
      href: pathFor(section.page, locale),
      current: sectionOf(page) === section.page,
    };
    if (section.page === "foundations") {
      item.groups = [
        {
          title: null,
          entries: FOUNDATION_IDS.map((id) => {
            const target: PageId = `foundation:${id}`;
            return {
              label: text.foundations.pages[id].title,
              href: pathFor(target, locale),
              current: page === target,
            };
          }),
        },
      ];
    }
    if (section.page === "patterns") {
      item.groups = [
        {
          title: null,
          entries: PATTERN_IDS.map((id) => {
            const target: PageId = `pattern:${id}`;
            return {
              label: text.patterns.pages[id].title,
              href: pathFor(target, locale),
              current: page === target,
            };
          }),
        },
      ];
    }
    if (section.page === "components") {
      item.groups = GROUPS.map((group) => ({
        title: group.title[locale],
        entries: group.files.map((file) => {
          const id: PageId = `component:${slugOf(file)}`;
          return { label: file, href: pathFor(id, locale), current: page === id };
        }),
      }));
    }
    return item;
  });
}
