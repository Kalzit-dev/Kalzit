import { useQuery } from "@tanstack/react-query";
import { getRouteApi } from "@tanstack/react-router";
import { useEffect } from "react";
import type { Me, OrgMembership } from "../api/auth";
import { isApiError } from "../api/client";
import type { Permission } from "../api/generated/shapes";
import { orgQuery } from "../api/orgs";
import { getLanguage, translate } from "../i18n/i18n";
import { withBase } from "../lib/basePath";
import { readPreference, readTabChoice, writePreference, writeTabChoice } from "../lib/storage";
import { showErrorToast } from "../lib/toasts";
import { isOrgGateCode } from "./gateCodes";

const appRoute = getRouteApi("/_app");

/** Kept in this browser per account: the organization last switched to. */
function orgKey(userId: string): string {
  return `kalzit.org.${userId}`;
}

/** The name of the organization last switched to, for one opened through server-admin reach. */
function orgNameKey(userId: string): string {
  return `kalzit.orgName.${userId}`;
}

/**
 * The organization this tab works in, `null` for the first membership. A tab keeps it from its
 * first look on: another tab that switches moves only itself and the tabs opened after it, never
 * one where somebody works. Without session storage every tab follows the last switch.
 */
function chosenOrg(userId: string): string | null {
  const own = readTabChoice(orgKey(userId));
  if (own !== null) {
    return own === "" ? null : own;
  }
  const last = readPreference(orgKey(userId));
  writeTabChoice(orgKey(userId), last ?? "");
  return last;
}

/**
 * The organization the UI works in: the one last picked in the workspace menu while the user is
 * still a member of it, else the first membership from /api/me; a server admin may belong to none.
 * A server admin also works in an organization they opened through their reach, without a
 * membership (`viaServerAdmin`); losing the role falls back to the first membership (board
 * Access084, frame 6).
 */
/** The organizations a server admin works in without a membership, by id. */
const viaServerAdmin = new Map<string, OrgMembership>();

export function currentOrgOf(me: Me): OrgMembership | undefined {
  const chosen = chosenOrg(me.id);
  const member = me.orgs.find((org) => org.id === chosen);
  if (member !== undefined) {
    return member;
  }
  if (me.isServerAdmin && chosen !== null) {
    const name =
      me.serverAdminOrgs?.find((org) => org.id === chosen)?.name ??
      readTabChoice(orgNameKey(me.id)) ??
      readPreference(orgNameKey(me.id));
    if (name !== null && name !== "") {
      // The same object while id and name stay, so hooks and memos that depend on it do not see
      // a new organization on every render.
      const known = viaServerAdmin.get(chosen);
      if (known?.name === name) {
        return known;
      }
      const opened: OrgMembership = {
        id: chosen,
        name,
        role: "owner",
        roleName: "owner",
        viaServerAdmin: true,
      };
      viaServerAdmin.set(chosen, opened);
      return opened;
    }
  }
  return me.orgs[0];
}

/**
 * Works in another organization from now on. Every page reads its organization when it loads, so
 * the app starts over: on the start page of the new one, or on `to` (a path of the app, such as
 * a data source to change there). `name` names an organization the server admin opens without a
 * membership. The choice travels through the browser's storage; where neither of the two takes it,
 * the app says so and stays, instead of starting over in the same organization.
 */
export function switchOrg(me: Me, orgId: string, name?: string, to = "/"): void {
  // Both, always: this tab's own, and the one the next new tab starts with.
  const kept = [writeTabChoice, writePreference].map((write) => {
    if (name !== undefined) {
      write(orgNameKey(me.id), name);
    }
    return write(orgKey(me.id), orgId);
  });
  if (!kept.includes(true)) {
    showErrorToast(translate(getLanguage(), "shell.org.switchNotStored"));
    return;
  }
  window.location.assign(withBase(to));
}

/**
 * A link opened in a new tab starts in the organization of the tab it came from: the tab in use
 * names its own as the one new tabs start with.
 */
export function useOrgForNewTabs(me: Me): void {
  useEffect(() => {
    const tell = () => {
      const org = currentOrgOf(me);
      if (document.visibilityState !== "visible" || org === undefined) return;
      if (org.viaServerAdmin === true) writePreference(orgNameKey(me.id), org.name);
      writePreference(orgKey(me.id), org.id);
    };
    window.addEventListener("focus", tell);
    document.addEventListener("visibilitychange", tell);
    return () => {
      window.removeEventListener("focus", tell);
      document.removeEventListener("visibilitychange", tell);
    };
  }, [me]);
}

export function useCurrentOrg(): OrgMembership | undefined {
  const { me } = appRoute.useRouteContext();
  return currentOrgOf(me);
}

export interface OrgPermissions {
  /**
   * True when the permission is granted in the current organization. Typed with the generated
   * permission catalog, so a misspelled permission fails the typecheck.
   */
  has: (permission: Permission) => boolean;
  /** Whether the user is a server admin; that is server-wide, not an org permission. */
  isServerAdmin: boolean;
  /** False until the permissions arrived; hide actions until then rather than flash them. */
  loaded: boolean;
}

/**
 * Effective permissions in the current organization, for hiding actions the user cannot take.
 * Only a convenience: the server checks every request on its own.
 */
export function useOrgPermissions(): OrgPermissions {
  const { me } = appRoute.useRouteContext();
  const org = currentOrgOf(me);
  const query = useQuery({
    ...orgQuery(org?.id ?? ""),
    enabled: org !== undefined,
  });
  return orgPermissionsOf(
    query.data?.permissions,
    me.isServerAdmin,
    // A failure counts as an answer for good: a page mounted because of it refetches the query,
    // which is "pending" again meanwhile (`isError` false), and a page that gives way to the
    // wait would unmount and mount again without end.
    org === undefined || query.data !== undefined || query.isError || query.errorUpdateCount > 0,
  );
}

/**
 * Whether the current organization's own record failed to load (an error, not a rule that
 * refuses the session: the shell shows that page itself), with a way to ask again. Its
 * permissions then count as loaded and empty (`useOrgPermissions`), which is not the same as
 * having none: a page that decides by them says the organization did not answer instead of
 * sending the person elsewhere. True from the first failure until an answer arrives, retries
 * included, so the page does not flash between the two.
 */
export function useOrgLoadFailure(): { failed: boolean; retry: () => void } {
  const { me } = appRoute.useRouteContext();
  const org = currentOrgOf(me);
  const query = useQuery({
    ...orgQuery(org?.id ?? ""),
    enabled: org !== undefined,
  });
  const error = query.error;
  const gated = isApiError(error) && isOrgGateCode(error.code);
  return {
    failed:
      org !== undefined &&
      query.data === undefined &&
      (query.isError || query.errorUpdateCount > 0) &&
      !gated,
    retry: () => {
      void query.refetch();
    },
  };
}

/** The permissions from what `GET /api/orgs/{orgId}` answered (none while it has not). */
export function orgPermissionsOf(
  permissions: readonly string[] | undefined,
  isServerAdmin: boolean,
  loaded: boolean,
): OrgPermissions {
  // Strings, not Permission: the server may grant permissions newer than this UI knows.
  const granted = new Set<string>(permissions ?? []);
  return {
    has: (permission) => granted.has(permission),
    isServerAdmin,
    loaded,
  };
}
