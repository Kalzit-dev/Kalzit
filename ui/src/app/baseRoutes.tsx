// The routes every area hangs off: the root, setup, sign-in and the signed-in app frame. Areas
// add their own routes under `appRoute` in `features/<area>/routes.tsx`.
import type { QueryClient } from "@tanstack/react-query";
import {
  createRootRouteWithContext,
  createRoute,
  lazyRouteComponent,
  notFound,
  Outlet,
  redirect,
} from "@tanstack/react-router";
import { keepDraftsOf, type Me, meQuery, setupStatusQuery, signInProvidersIn } from "../api/auth";
import { type ErrorCode, isApiError } from "../api/client";
import { brandingIn } from "../appearance/api";
import { ownPageIn } from "../auth/ownPageApi";
import { safeRedirect } from "../auth/redirect";
import { SsoTestDonePage } from "../auth/SsoTestDonePage";
import { SSO_OUTCOMES, type SsoOutcome } from "../auth/ssoOutcome";
import { HELP_PAGES } from "../help/helpPages";
import { getLanguage } from "../i18n/i18n";
import { painted } from "../lib/painted";
import { ErrorPage, NotFoundPage } from "../pages/StatusPages";
import { AppShell } from "../shell/AppShell";
import { primeShell } from "../shell/primeShell";
import { preloadServerAdminBand } from "../shell/serverAdminBandSource";
import { freshRights, pagePrimed } from "./primePage";
import { loadAnew, openFor, openForAnother, signedOutInAnotherTab } from "./tabSession";

export interface RouterContext {
  queryClient: QueryClient;
}

export interface LoginSearch {
  redirect?: string | undefined;
  /** Set by signing out, so the sign-in page confirms it. */
  signedOut?: true | undefined;
  /** Set when a request found the session ended, so the sign-in page says why. */
  expired?: true | undefined;
  /** How a sign-in through a provider ended, when the server sent the browser back here. */
  sso?: SsoOutcome | undefined;
  /** The provider of that sign-in (its slug). */
  provider?: string | undefined;
  /** The error id that leads admins to the audit entry (`7Q2K-91XD`). */
  ref?: string | undefined;
  /** Set when a sign-in through a provider goes on with Kalzit's second factor. */
  secondFactor?: true | undefined;
  /** A way to sign in that is not on the page: a provider's slug, `passkey` or `password`. */
  weg?: string | undefined;
  /** Shows the page to someone signed in too (the settings of the sign-in page open it). */
  vorschau?: true | undefined;
}

const SLUG = /^[a-z0-9][a-z0-9-]{0,39}$/;
const REF = /^[A-Za-z0-9-]{1,40}$/;

function matching(value: unknown, pattern: RegExp): string | undefined {
  return typeof value === "string" && pattern.test(value) ? value : undefined;
}

/**
 * Keeps only a safe same-origin redirect target. The key is always returned, even as undefined:
 * the router merges the validated search over the raw one, so a key left out would keep the
 * unchecked value from the URL.
 */
export function parseLoginSearch(search: Record<string, unknown>): LoginSearch {
  return {
    redirect: safeRedirect(search.redirect),
    signedOut: search.signedOut === true || search.signedOut === "true" ? true : undefined,
    expired: search.expired === true || search.expired === "true" ? true : undefined,
    sso: SSO_OUTCOMES.find((outcome) => outcome === search.sso),
    provider: matching(search.provider, SLUG),
    ref: matching(search.ref, REF),
    secondFactor:
      search.secondFactor === 1 || search.secondFactor === "1" || search.secondFactor === true
        ? true
        : undefined,
    weg: matching(search.weg, SLUG),
    vorschau:
      search.vorschau === 1 || search.vorschau === "1" || search.vorschau === true
        ? true
        : undefined,
  };
}

/**
 * The page's design before its first frame, so its layout does not change under the person's
 * eyes. Without an answer the page is the standard one.
 */
async function primeDesign(queryClient: QueryClient): Promise<void> {
  await queryClient.ensureQueryData(brandingIn(getLanguage())).catch(() => undefined);
}

async function isSetupNeeded(queryClient: QueryClient): Promise<boolean> {
  const status = await queryClient.ensureQueryData(setupStatusQuery);
  return status.needed;
}

/**
 * Asks the server on every real navigation instead of trusting the cache, so a revoked session
 * or a changed role takes effect on the next page change, not after the cache expires. Preloads
 * (hovering a link) use the cache: they would otherwise send a request per hover, and the real
 * navigation that may follow checks again anyway.
 */
function currentUser(queryClient: QueryClient, preload: boolean) {
  return preload
    ? queryClient.ensureQueryData(meQuery)
    : queryClient.fetchQuery({ ...meQuery, staleTime: 0 });
}

/** Failures that say nothing about the session: no connection, or a server that is starting. */
const OUTAGE: readonly ErrorCode[] = ["network", "internal", "busy"];

/**
 * `currentUser` for a page of the app. While the server cannot answer, the person signed in until
 * now stays so: the app keeps its frame and the page says itself what did not load. The server
 * checks every request of that page anyway, and a 401 still leads to the sign-in page.
 */
async function signedInUser(queryClient: QueryClient, preload: boolean): Promise<Me | null> {
  const known = queryClient.getQueryData(meQuery.queryKey);
  if (preload || known === undefined || known === null) {
    return currentUser(queryClient, preload);
  }
  try {
    // Not tried again: with the account known there is nothing to wait for.
    return await queryClient.fetchQuery({ ...meQuery, staleTime: 0, retry: false });
  } catch (error) {
    if (isApiError(error) && OUTAGE.includes(error.code)) {
      return known;
    }
    throw error;
  }
}

/** The address each client's session was last checked for. */
const checkedFor = new WeakMap<QueryClient, { pathname: string; href: string }>();

/**
 * The signed-in person without asking the server, when only the search parameters or the hash of
 * the address change (a filter, a sort order, a time range): that is the same page, whose own
 * requests the server checks one by one, and a session that ended shows with the first of them.
 * Undefined for another page, for the same address again (a reload of the page's data), and while
 * nobody or somebody changed is signed in.
 */
function samePageUser(queryClient: QueryClient, to: { pathname: string; href: string }) {
  const last = checkedFor.get(queryClient);
  if (last === undefined || last.pathname !== to.pathname || last.href === to.href) {
    return undefined;
  }
  const state = queryClient.getQueryState(meQuery.queryKey);
  return state?.isInvalidated === true ? undefined : (state?.data ?? undefined);
}

export const rootRoute = createRootRouteWithContext<RouterContext>()({
  component: Outlet,
  errorComponent: ErrorPage,
  notFoundComponent: NotFoundPage,
});

export const setupRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/setup",
  // Once setup is done the page only says so; someone signed in goes on to Start (a reload of
  // the last step of setup).
  beforeLoad: async ({ context, preload }) => {
    if (!(await isSetupNeeded(context.queryClient))) {
      const me = await currentUser(context.queryClient, preload);
      if (me !== null) {
        throw redirect({ to: "/", replace: true });
      }
    }
  },
  component: lazyRouteComponent(() => import("../auth/SetupPage"), "SetupPage"),
});

export const loginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/login",
  validateSearch: parseLoginSearch,
  beforeLoad: async ({ context, search, preload }) => {
    if (await isSetupNeeded(context.queryClient)) {
      throw redirect({ to: "/setup", replace: true });
    }
    const me = await currentUser(context.queryClient, preload);
    if (me !== null && search.vorschau !== true) {
      throw redirect({ href: search.redirect ?? "/", replace: true });
    }
    // The buttons of the identity providers come first; the page shows once they are known, so
    // the password form does not flash and fold away. Without an answer it shows the plain form.
    const { queryClient } = context;
    await Promise.all([
      queryClient
        .ensureQueryData(signInProvidersIn(getLanguage(), search.weg ?? search.provider))
        .catch(() => undefined),
      primeDesign(queryClient),
    ]);
  },
  component: lazyRouteComponent(() => import("../auth/LoginPage"), "LoginPage"),
});

/**
 * The German address the server sends the browser back to after a sign-in through a provider
 * (`/anmelden?sso=failed&provider=...&ref=...`); it shows the sign-in page with the same search.
 */
export const anmeldenRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/anmelden",
  validateSearch: parseLoginSearch,
  beforeLoad: ({ search }) => {
    throw redirect({ to: "/login", search, replace: true });
  },
});

/**
 * The fixed, unlinked sign-in with a password (`/anmelden/lokal`): always the form, posting to
 * `/api/auth/login/local`, so the break-glass admin gets in while password sign-in is off.
 */
export const localLoginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/anmelden/lokal",
  validateSearch: parseLoginSearch,
  beforeLoad: async ({ context, search, preload }) => {
    if (await isSetupNeeded(context.queryClient)) {
      throw redirect({ to: "/setup", replace: true });
    }
    const me = await currentUser(context.queryClient, preload);
    if (me !== null) {
      throw redirect({ href: search.redirect ?? "/", replace: true });
    }
  },
  component: lazyRouteComponent(() => import("../auth/LoginPage"), "LocalLoginPage"),
});

/** Where a test sign-in of the administration ends, in the window it opened. */
export const ssoTestRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/anmelden/sso-test",
  component: SsoTestDonePage,
});

/**
 * The pages behind the links Kalzit mails (docs/api/mail.md): open without a session, since the
 * link's token is what counts. The token is in the fragment, which never reaches a server.
 */
export const inviteRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/invite",
  beforeLoad: async ({ context }) => {
    if (await isSetupNeeded(context.queryClient)) {
      throw redirect({ to: "/setup", replace: true });
    }
    await primeDesign(context.queryClient);
  },
  component: lazyRouteComponent(() => import("../auth/InvitePage"), "InvitePage"),
});

export const resetPasswordRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/reset-password",
  beforeLoad: async ({ context }) => {
    if (await isSetupNeeded(context.queryClient)) {
      throw redirect({ to: "/setup", replace: true });
    }
    await primeDesign(context.queryClient);
  },
  component: lazyRouteComponent(() => import("../auth/ResetPasswordPage"), "ResetPasswordPage"),
});

/**
 * An own text page of the server (imprint, privacy; docs/api/sign-in-page.md), public and in the
 * layout of the sign-in page. An unknown one is not found, like every unknown address.
 */
export const ownPageRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/seite/$slug",
  beforeLoad: async ({ context, params }) => {
    const { queryClient } = context;
    await Promise.all([
      queryClient.ensureQueryData(ownPageIn(params.slug, getLanguage())).catch((error: unknown) => {
        if (isApiError(error, "not_found")) {
          throw notFound();
        }
        throw error;
      }),
      primeDesign(queryClient),
    ]);
  },
  component: lazyRouteComponent(() => import("../auth/OwnPage"), "OwnPage"),
});

/** `/seite` alone names no page: on to the sign-in, whose footer leads to the pages there are. */
export const ownPagesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/seite",
  beforeLoad: () => {
    throw redirect({ to: "/login", replace: true });
  },
});

/** Self-registration (docs/api/mail.md): asking for the link, and the page behind it. */
export const registerRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/register",
  beforeLoad: async ({ context }) => {
    if (await isSetupNeeded(context.queryClient)) {
      throw redirect({ to: "/setup", replace: true });
    }
    await primeDesign(context.queryClient);
  },
  component: lazyRouteComponent(() => import("../auth/RegisterPage"), "RegisterPage"),
});

export const confirmEmailRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/confirm-email",
  beforeLoad: ({ context }) => primeDesign(context.queryClient),
  component: lazyRouteComponent(() => import("../auth/ConfirmEmailPage"), "ConfirmEmailPage"),
});

/**
 * The guide pages needed before signing in (getting started, installation), shipped with the UI
 * and readable without an account. Other names are not found.
 */
export const helpRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/help/$page",
  beforeLoad: ({ params }) => {
    if (!HELP_PAGES.some((page) => page === params.page)) {
      throw notFound();
    }
  },
  component: lazyRouteComponent(() => import("../help/HelpPage"), "HelpPage"),
});

/**
 * The pages of public links and public snapshots (docs/api/sharing.md): open without a session,
 * the token in the address is what counts. No setup or sign-in check: a visitor never meets
 * either, and an address that does not work shows one neutral message.
 */
export const publicDashboardRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/public/dashboards/$token",
  component: lazyRouteComponent(
    () => import("../features/sharing/PublicPages"),
    "PublicDashboardPage",
  ),
});

export const publicSnapshotRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/public/snapshots/$token",
  component: lazyRouteComponent(
    () => import("../features/sharing/PublicPages"),
    "PublicSnapshotPage",
  ),
});

/** A public link and a public snapshot of an exploration (docs/api/explorations.md). */
export const publicExplorationRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/public/explorations/$token",
  component: lazyRouteComponent(
    () => import("../features/sharing/PublicExploration"),
    "PublicExplorationLinkPage",
  ),
});

export const publicExplorationSnapshotRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/public/exploration-snapshots/$token",
  component: lazyRouteComponent(
    () => import("../features/sharing/PublicExploration"),
    "PublicExplorationSnapshotPage",
  ),
});

/**
 * Any other address under `/public` (no token, more segments): the same neutral page as a token
 * that does not work, never the app's "not found" with its way into the app.
 */
export const publicOtherRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/public/$",
  component: lazyRouteComponent(() => import("../features/sharing/PublicPages"), "Unavailable"),
});

/** Everything behind sign-in. The guard hands the signed-in user to every page below it. */
export const appRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: "_app",
  beforeLoad: async ({ context, location, preload }) => {
    if (await isSetupNeeded(context.queryClient)) {
      throw redirect({ to: "/setup", replace: true });
    }
    const known = preload ? undefined : samePageUser(context.queryClient, location);
    if (known !== undefined && !openForAnother(context.queryClient, known)) {
      checkedFor.set(context.queryClient, { pathname: location.pathname, href: location.href });
      // The choice itself first (its list closes), then the page draws what follows from it.
      await painted();
      return { me: known };
    }
    // The person's permissions and the page's first data are on their way beside this check
    // (primePage.ts); the page itself shows only after the check and the permissions, so nothing
    // of it is seen with a session that ended or a right that is gone.
    const rights = preload ? undefined : freshRights(context.queryClient);
    // Someone was signed in here until now: the sign-in page says that the session ended, also
    // when this check hears of it before one of the other requests does (app.tsx).
    const expired = context.queryClient.getQueryData(meQuery.queryKey) ? true : undefined;
    const me = await signedInUser(context.queryClient, preload);
    if (me === null) {
      if (signedOutInAnotherTab(context.queryClient)) {
        throw redirect({ to: "/login", search: { signedOut: true }, replace: true });
      }
      const back = safeRedirect(location.href);
      throw redirect({
        to: "/login",
        search: {
          ...(back === undefined || back === "/" ? {} : { redirect: back }),
          ...(expired === undefined ? {} : { expired }),
        },
        replace: true,
      });
    }
    if (!preload) {
      // A tab loads anew when another account has signed in, or the organization changed.
      if (openForAnother(context.queryClient, me)) {
        return loadAnew(context.queryClient, me);
      }
      openFor(context.queryClient, me);
      // Also for a sign-in that loaded the app anew (through a provider): a draft someone else
      // left in this tab when their session ended goes.
      keepDraftsOf(me.id);
      // The sidebar's data before its first frame (cached after the first page load), and the
      // server-admin band, which sits above the page.
      await Promise.all([
        rights,
        primeShell(context.queryClient, me),
        preloadServerAdminBand(me),
        pagePrimed(context.queryClient),
      ]);
      checkedFor.set(context.queryClient, { pathname: location.pathname, href: location.href });
    }
    return { me };
  },
  component: AppShell,
});
