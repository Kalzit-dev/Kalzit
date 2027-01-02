import {
  MutationCache,
  type Query,
  QueryCache,
  QueryClient,
  QueryClientProvider,
  type QueryKey,
} from "@tanstack/react-query";
import { type RouterHistory, RouterProvider } from "@tanstack/react-router";
import { useEffect } from "react";
import { forgetSessionData, meQuery } from "../api/auth";
import {
  isApiError,
  isSessionEnded,
  setRightsChangedHandler,
  setSessionEndHandler,
} from "../api/client";
import { ORG_QUERY_KEY } from "../api/orgs";
import { retryDelayMs, shouldRetryMutation, shouldRetryQuery } from "../api/retry";
import { safeRedirect } from "../auth/redirect";
import { registrationKey } from "../auth/registrationApi";
import { staleTimeOf } from "./primePage";
import { type AppRouter, createAppRouter } from "./router";
import { followSignOut, watchSignOut } from "./tabSession";

export interface AppOptions {
  history?: RouterHistory;
  /** Tests turn retries off so failures surface at once. */
  retry?: boolean;
}

export interface KalzitApp {
  queryClient: QueryClient;
  router: AppRouter;
}

/** How long a page that a question keeps open may still show data of the session that ended. */
export const DATA_AFTER_SESSION_MS = 5 * 60_000;

/**
 * Builds the query client and router and wires them together: any request that comes back
 * `unauthenticated` (an expired session) drops the cached user and sends the user to sign in,
 * returning to the current page afterwards; the session's data goes once the page has left, or
 * soon after when a question about unsaved work keeps the page open.
 */
export function createApp(options: AppOptions = {}): KalzitApp {
  let router: AppRouter | undefined;
  /** On the way to sign in, or held by a question about unsaved work. */
  let leaving = false;
  let limit = 0;

  function onError(error: unknown, background = false) {
    if (!isApiError(error, "unauthenticated") || router === undefined) {
      return;
    }
    // Signed out in another tab: no session that ended by itself.
    if (followSignOut(queryClient)) {
      return;
    }
    queryClient.setQueryData(meQuery.queryKey, null);
    const app = router;
    const forget = () => {
      leaving = false;
      if (app.state.location.pathname === "/login") {
        window.clearTimeout(limit);
        // What the sign-in page shows of the server stays, as it does when someone signs in there.
        forgetSessionData(queryClient, [["signInProviders"], ["branding"], registrationKey]);
      }
    };
    // A request that was on its way when the guard already sent the user to sign in must not
    // send them there again: that would drop the page to return to.
    if (router.state.location.pathname === "/login") {
      forget();
      return;
    }
    // The question was asked; what the page reads again by itself does not ask it once more.
    if (leaving && background) {
      return;
    }
    if (!leaving) {
      window.clearTimeout(limit);
      limit = window.setTimeout(() => {
        if (queryClient.getQueryData(meQuery.queryKey) === null) {
          forgetSessionData(queryClient);
        }
      }, DATA_AFTER_SESSION_MS);
    }
    leaving = true;
    const back = safeRedirect(router.state.location.href);
    // The page leaves before the cache is emptied: without its data it would go blank, and the
    // question about work that could not be kept with it. Kept by that question, it keeps both.
    void router
      .navigate({
        to: "/login",
        search:
          back === undefined || back === "/"
            ? { expired: true }
            : { redirect: back, expired: true },
        replace: true,
      })
      .then(forget);
  }

  /**
   * A read refused or cancelled because the session ended has not failed: it goes back to what it
   * had, as a cancelled read does, instead of showing an error on a page that is being left.
   */
  function onQueryError(error: unknown, query: Query<unknown, unknown, unknown, QueryKey>) {
    if (!isSessionEnded(error)) {
      onError(error, query.state.data !== undefined);
      return;
    }
    const hasData = query.state.data !== undefined;
    query.setState({
      status: hasData ? "success" : "pending",
      fetchStatus: "idle",
      error: null,
      fetchFailureCount: 0,
      fetchFailureReason: null,
    });
  }

  const queryClient = new QueryClient({
    queryCache: new QueryCache({ onError: onQueryError }),
    mutationCache: new MutationCache({ onError: (error) => onError(error) }),
    defaultOptions: {
      // `networkMode`: a request is sent whatever the browser believes about the connection. Left
      // at its default, one made "offline" waits without a word and is sent once the connection is
      // back, even after Cancel; and a server on this machine or in the local network is not asked
      // at all. Sent at once it is answered, or fails with the message every failure has.
      queries: {
        networkMode: "always",
        // Off by default with "always": what is on screen is still read again on a reconnect.
        refetchOnReconnect: true,
        retry: options.retry === false ? false : shouldRetryQuery,
        retryDelay: retryDelayMs,
        refetchOnWindowFocus: false,
        staleTime: staleTimeOf,
      },
      mutations: {
        networkMode: "always",
        retry: options.retry === false ? false : shouldRetryMutation,
        retryDelay: retryDelayMs,
      },
    },
  });

  // When the session ends its reads stop as cancelled, back to where they were, rather than
  // failing with the cancelled request.
  setSessionEndHandler(() => void queryClient.cancelQueries());
  // After a change of rights the caller's own permissions are read again: buttons follow what the
  // server allows now, not what it allowed before (RG-22).
  setRightsChangedHandler(() => void queryClient.invalidateQueries({ queryKey: [ORG_QUERY_KEY] }));

  router = createAppRouter(queryClient, options.history);
  return { queryClient, router };
}

export function App({ app }: { app: KalzitApp }) {
  useEffect(() => watchSignOut(app.queryClient), [app]);
  return (
    <QueryClientProvider client={app.queryClient}>
      <RouterProvider router={app.router} />
    </QueryClientProvider>
  );
}
