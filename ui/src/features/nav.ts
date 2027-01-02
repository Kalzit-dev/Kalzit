import type { MessageKey } from "../i18n/i18n";
import type { OrgPermissions } from "../org/useOrg";
import { HOME_NAV, type NavItem } from "../shell/navItem";
import { membersNav } from "./admin/membersNav";
import { adminNav } from "./admin/nav";
import { askNav, useAiUsable } from "./ai/chat/nav";
import { alertingNav, useAlertingGranted } from "./alerting/nav";
import { dashboardsNav } from "./dashboards/nav";
import { datasourcesNav } from "./datasources/nav";
import { exploreNav, useQueryGrant } from "./explore/nav";
import { reportsNav, useReportsGranted } from "./reports/nav";
import { accountNav } from "./settings/nav";

export interface NavSection {
  /** A small heading over the group (ORGANIZATION); a group without one is set apart by a line. */
  heading?: MessageKey;
  items: readonly NavItem[];
}

/**
 * The main navigation in display order, in groups: the start page, working with data, the
 * organization (Members to read, Verwaltung) and the person's own account (Konto, also in the
 * account menu). A new area adds its entry here, not in the shell.
 */
export const NAV_SECTIONS: readonly NavSection[] = [
  { items: [HOME_NAV] },
  { items: [dashboardsNav, exploreNav, askNav, alertingNav, reportsNav, datasourcesNav] },
  { heading: "nav.group.org", items: [membersNav, adminNav] },
  { items: [accountNav] },
];

export const NAV_ITEMS: readonly NavItem[] = NAV_SECTIONS.flatMap((section) => section.items);

/** What the `useGranted` hooks of the entries answer, by address; undefined while one waits. */
export type NavGrants = Readonly<Record<string, boolean | undefined>>;

/** Every entry with a `useGranted`, in the order `useNavGrants` asks them. */
export const GRANTED_ENTRIES: readonly NavItem[] = [exploreNav, askNav, alertingNav, reportsNav];

/**
 * What those entries' hooks answer, for a place that lists the whole navigation (the search, the
 * handbook's links).
 */
export function useNavGrants(): NavGrants {
  const answers = [useQueryGrant(), useAiUsable(), useAlertingGranted(), useReportsGranted()];
  return Object.fromEntries(GRANTED_ENTRIES.map((item, index) => [item.to, answers[index]]));
}

/** Whether the person sees the entry in the navigation, by permission or by a grant. */
export function seesEntry(item: NavItem, permissions: OrgPermissions, grants: NavGrants): boolean {
  return (item.visible?.(permissions) ?? true) || grants[item.to] === true;
}
