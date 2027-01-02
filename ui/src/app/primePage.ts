import type { FetchQueryOptions, Query, QueryClient, QueryKey } from "@tanstack/react-query";
import { type Me, meQuery, setupStatusQuery } from "../api/auth";
import { ORG_QUERY_KEY, orgQuery } from "../api/orgs";
import { orgAppearanceQuery } from "../appearance/api";
import { teamContextQuery } from "../org/teamContext";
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
  /** The team whose lists the page shows, `null` for all areas; undefined while that is unknown. */
  team: string | null | undefined;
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

/** The longest a new page waits for the person's permissions, before it opens without any. */
export const RIGHTS_WAIT_MS = 3_000;

/** An answer asked for ahead counts as fresh for this long, so the page does not ask again. */
const JUST_ASKED_MS = 2_000;

/** When the answer that was asked for ahead came, by query. */
const askedAhead = new WeakMap<object, number>();

/**
 * How long an answer is good for a query that does not say so itself: not at all, except for the
 * one that was asked for ahead of the page that now mounts.
 */
export function staleTimeOf(query: AnyQuery): number {
  return askedAhead.get(query) === query.state.dataUpdatedAt ? JUST_ASKED_MS : 0;
}

type AnyQuery = Query<unknown, Error, unknown, QueryKey>;

/** The first data of the page the router is on its way to, and what of it is still asked for. */
const ahead = new WeakMap<QueryClient, { done: Promise<unknown>; open: Set<AnyQuery> }>();

/** Takes an earlier answer out of the cache, as if the query had never been answered. */
function forgetAnswer(query: AnyQuery): void {
  if (query.state.data !== undefined && !query.isActive()) {
    query.setState({ data: undefined, dataUpdatedAt: 0, status: "pending", error: null });
  }
}

/**
 * Resolves when the data asked for ahead is there, failed, or took longer than `PAGE_WAIT_MS`.
 * An earlier answer the server has not confirmed by then is forgotten: the page shows its
 * placeholder, never something the person may no longer read.
 */
export async function pagePrimed(queryClient: QueryClient): Promise<void> {
  const page = ahead.get(queryClient);
  if (page === undefined) {
    return;
  }
  await page.done;
  page.open.forEach(forgetAnswer);
}

/**
 * Reads the person's permissions again, beside the check of the session: a page decides by them
 * what it shows, and must not decide by a right that is gone. When they do not come, or not within
 * `RIGHTS_WAIT_MS`, the earlier ones are forgotten, with every earlier answer that nothing on the
 * page reads now: the new page opens empty and waits for them itself.
 */
export async function freshRights(queryClient: QueryClient): Promise<void> {
  const me = queryClient.getQueryData(meQuery.queryKey);
  const org = me === undefined || me === null ? undefined : currentOrgOf(me);
  const again = () => void queryClient.invalidateQueries({ queryKey: [ORG_QUERY_KEY] });
  const known =
    org === undefined
      ? undefined
      : queryClient.getQueryCache().find({ queryKey: orgQuery(org.id).queryKey });
  if (org === undefined || known?.state.data === undefined) {
    // Nothing is known to be allowed: the pages wait for the answer themselves.
    again();
    return;
  }
  const forget = () => {
    // As if it was never asked, failures included: those would count as an answer (org/useOrg.ts).
    known.setState({
      data: undefined,
      dataUpdatedAt: 0,
      status: "pending",
      error: null,
      errorUpdateCount: 0,
    });
    // A page may show an earlier answer while it waits for the permissions: none of them is left.
    const own = new Set<unknown>([meQuery.queryKey[0], setupStatusQuery.queryKey[0]]);
    queryClient.removeQueries({
      type: "inactive",
      predicate: (query) => !own.has(query.queryKey[0]),
    });
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<"late">((resolve) => {
    timer = setTimeout(() => resolve("late"), RIGHTS_WAIT_MS);
  });
  const answer = queryClient.fetchQuery({ ...orgQuery(org.id), staleTime: 0, retry: false }).then(
    () => "here" as const,
    () => "failed" as const,
  );
  const outcome = await Promise.race([answer, limit]);
  clearTimeout(timer);
  if (outcome === "here") {
    return;
  }
  forget();
  if (outcome === "failed") {
    again();
  }
  // Late: the request is still on its way, and its answer goes to the page that waits for it.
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
  const details =
    org === undefined ? undefined : queryClient.getQueryData(orgQuery(org.id).queryKey);
  if (org === undefined || details === undefined) {
    return;
  }
  const waits: Promise<unknown>[] = [];
  const open = new Set<AnyQuery>();
  const ask: AskAhead = (options) => {
    const known = queryClient.getQueryCache().find({ queryKey: options.queryKey });
    // Something on the page now reads it: a new page gets the same answer.
    if (known?.isActive() === true) {
      return;
    }
    const asked = queryClient.prefetchQuery(options);
    const query = queryClient.getQueryCache().find({ queryKey: options.queryKey });
    // Not asked: the answer is still good.
    if (query === undefined || query.state.fetchStatus === "idle") {
      return;
    }
    open.add(query);
    waits.push(
      asked.then(() => {
        open.delete(query);
        if (query.state.status === "success") {
          askedAhead.set(query, query.state.dataUpdatedAt);
        } else {
          forgetAnswer(query);
        }
      }),
    );
  };
  const [routes, params] = router.getMatchedRoutes(pathname);
  const teams = queryClient.getQueryData(teamContextQuery(org.id).queryKey);
  const visit: PageVisit = {
    orgId: org.id,
    permissions: orgPermissionsOf(details.permissions, me.isServerAdmin, true),
    params,
    team:
      teams === undefined
        ? undefined
        : (teams.teams.find((team) => team.id === teams.teamId)?.id ?? null),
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
  const done = Promise.race([Promise.all(waits), limit]).then(() => clearTimeout(timer));
  ahead.set(queryClient, { done, open });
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
