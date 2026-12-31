import type { FetchQueryOptions, Query, QueryClient, QueryKey } from "@tanstack/react-query";
import { type Me, meQuery } from "../api/auth";
import { orgQuery } from "../api/orgs";
import { orgAppearanceQuery } from "../appearance/api";
import { currentOrgOf, type OrgPermissions, orgPermissionsOf } from "../org/useOrg";
import { preferencesQuery } from "../preferences/preferences";
import { primeShell } from "../shell/primeShell";
import type { AppRouter } from "./router";

/** Starts one of a page's first requests, unless its answer is here and still good. */
export type AskAhead = <TData, TKey extends QueryKey>(
  options: FetchQueryOptions<TData, Error, TData, TKey>,
) => void;

/** What a route is told about the visit it prepares. */
export interface PageVisit {
  orgId: string;
  permissions: OrgPermissions;
  params: Readonly<Record<string, string>>;
}

declare module "@tanstack/react-router" {
  interface StaticDataRouteOption {
    /**
     * Asks for the data the page draws first, beside the check of the session, which the page
     * itself waits for (`appRoute`, baseRoutes.tsx). Only with the options the page uses, and
     * only what the caller may read.
     */
    prime?: (ask: AskAhead, visit: PageVisit) => void;
  }
}

/**
 * The longest a new page waits for the data asked for ahead. Past it the page shows and fills in,
 * with its own placeholders.
 */
export const PAGE_WAIT_MS = 200;

/** An answer asked for ahead counts as fresh for this long, so the page does not ask again. */
const JUST_ASKED_MS = 2_000;

/** When the answer that was asked for ahead came, by query. */
const askedAhead = new WeakMap<object, number>();

/**
 * How long an answer is good for a query that does not say so itself: not at all, except for the
 * one that was asked for ahead of the page that now mounts.
 */
export function staleTimeOf(query: Query<unknown, Error, unknown, QueryKey>): number {
  return askedAhead.get(query) === query.state.dataUpdatedAt ? JUST_ASKED_MS : 0;
}

/** The first data of the page the router is on its way to. */
const ahead = new WeakMap<QueryClient, Promise<unknown>>();

/**
 * Resolves when the data asked for ahead is there, failed, or took longer than `PAGE_WAIT_MS`.
 */
export function pagePrimed(queryClient: QueryClient): Promise<unknown> {
  return ahead.get(queryClient) ?? Promise.resolve();
}

/** Asks for the first data of the page at `pathname`, for the signed-in person `me`. */
export function primePage(
  router: AppRouter,
  queryClient: QueryClient,
  me: Me,
  pathname: string,
): void {
  ahead.delete(queryClient);
  const org = currentOrgOf(me);
  // Without the permissions a request could be one the server refuses: the page asks itself then.
  const details = org === undefined ? undefined : queryClient.getQueryData(orgQuery(org.id).queryKey);
  if (org === undefined || details === undefined) {
    return;
  }
  const waits: Promise<unknown>[] = [];
  const ask: AskAhead = (options) => {
    const known = queryClient.getQueryCache().find({ queryKey: options.queryKey });
    // Something on the page now reads it: a new page gets the same answer.
    if (known?.isActive() === true) {
      return;
    }
    const asked = queryClient.prefetchQuery(options).then(() => {
      const query = queryClient.getQueryCache().find({ queryKey: options.queryKey });
      if (query !== undefined) {
        askedAhead.set(query, query.state.dataUpdatedAt);
      }
    });
    if (known?.state.data === undefined) {
      waits.push(asked);
    }
  };
  const [routes, params] = router.getMatchedRoutes(pathname);
  const visit: PageVisit = {
    orgId: org.id,
    permissions: orgPermissionsOf(details.permissions, me.isServerAdmin, true),
    params,
  };
  for (const route of routes) {
    // The page's code too. A failure is left to the page's own load, which says so.
    void router.loadRouteChunk(route)?.catch(() => undefined);
    route.options.staticData?.prime?.(ask, visit);
  }
  if (waits.length === 0) {
    return;
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, PAGE_WAIT_MS);
  });
  ahead.set(
    queryClient,
    Promise.race([Promise.all(waits), limit]).then(() => clearTimeout(timer)),
  );
}

/** Asks ahead at every change of the page while someone is signed in. */
export function primeOnNavigation(router: AppRouter, queryClient: QueryClient): void {
  router.subscribe("onBeforeLoad", ({ pathChanged, toLocation }) => {
    if (!pathChanged) {
      return;
    }
    const me = queryClient.getQueryData(meQuery.queryKey);
    if (me === undefined || me === null) {
      ahead.delete(queryClient);
      return;
    }
    primePage(router, queryClient, me, toLocation.pathname);
  });
}

/**
 * Loads what the app shows first for someone who just signed in: the sidebar's data, the person's
 * preferences and the first data of the page at `href`. Resolves once the sidebar's data is there
 * (or took too long, primeShell.ts), as the first page would wait for it; the rest goes on.
 * Only after the previous session's data was dropped (`forgetAccountData`).
 */
export async function primeSignIn(
  router: AppRouter,
  queryClient: QueryClient,
  me: Me,
  href: string,
): Promise<void> {
  const org = currentOrgOf(me);
  // Where the start page leads this person (preferences/startDashboard.ts).
  void queryClient.prefetchQuery(preferencesQuery(me.id));
  if (org !== undefined) {
    void queryClient.prefetchQuery(orgAppearanceQuery(org.id));
  }
  await primeShell(queryClient, me);
  primePage(router, queryClient, me, new URL(href, window.location.origin).pathname);
}
