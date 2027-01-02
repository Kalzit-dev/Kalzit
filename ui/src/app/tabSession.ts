import type { QueryClient } from "@tanstack/react-query";
import type { AnyRouter } from "@tanstack/react-router";
import { forgetSessionData, keepDraftsOf, type Me } from "../api/auth";
import { forgetKeptDrafts } from "../features/comments/keptDrafts";
import { dropEndedDrafts, endDrafts, isSignOutMark, signedOutElsewhere } from "../lib/draftStorage";
import { currentOrgOf } from "../org/useOrg";

/**
 * Who the pages of this tab were opened for. Every tab of a browser shares one session, and
 * another tab may end it or sign someone else in: a tab loads anew when another account has signed
 * in, and goes to the sign-in page when its person signed out in another tab.
 */
interface Shown {
  userId: string;
  orgId: string | undefined;
}

const shown = new WeakMap<QueryClient, Shown>();
const routers = new WeakMap<QueryClient, AnyRouter>();

/** Follows `router`: once no page of the app is on screen, this tab is open for nobody. */
export function watchTab(queryClient: QueryClient, router: AnyRouter, appRouteId: string): void {
  routers.set(queryClient, router);
  router.subscribe("onResolved", () => {
    if (!router.state.matches.some((match) => match.routeId === appRouteId)) {
      shown.delete(queryClient);
    }
  });
}

/** The pages of this tab are open for `me`, in the organization the tab works in. */
export function openFor(queryClient: QueryClient, me: Me): void {
  shown.set(queryClient, { userId: me.id, orgId: currentOrgOf(me)?.id });
}

/** Whether the pages on screen were opened for another account, organization or sign-in. */
export function openForAnother(queryClient: QueryClient, me: Me): boolean {
  const before = shown.get(queryClient);
  return (
    before !== undefined &&
    (before.userId !== me.id ||
      signedOutElsewhere(me.id) ||
      // Without an organization there was nothing of one on the page.
      (before.orgId !== undefined && before.orgId !== currentOrgOf(me)?.id))
  );
}

/**
 * Loads the page anew for `me`, without a question: the navigation that led here asked already.
 * Never settles, so nothing of the page on screen is drawn for the new account meanwhile.
 */
export function loadAnew(queryClient: QueryClient, me: Me): Promise<never> {
  const before = shown.get(queryClient);
  forgetSessionData(queryClient);
  if (before !== undefined && (before.userId !== me.id || signedOutElsewhere(me.id))) {
    endDrafts(before.userId);
    forgetKeptDrafts();
    if (before.userId !== me.id) {
      keepDraftsOf(me.id);
    }
  }
  // Takes the leave guards' hold on the browser's own "leave page?" with it.
  routers.get(queryClient)?.history.destroy();
  window.location.reload();
  return new Promise<never>(() => {});
}

/** Whether the person this tab is open for signed out on purpose in another tab. */
export function signedOutInAnotherTab(queryClient: QueryClient): boolean {
  const before = shown.get(queryClient);
  return before !== undefined && signedOutElsewhere(before.userId);
}

/**
 * Signing out holds for every tab: their drafts go, and a page of the person gives way to the
 * sign-in page without a question. Answers whether this tab was such a page.
 */
export function followSignOut(queryClient: QueryClient): boolean {
  dropEndedDrafts();
  const router = routers.get(queryClient);
  if (router === undefined || !signedOutInAnotherTab(queryClient)) {
    return false;
  }
  forgetKeptDrafts();
  if (router.state.location.pathname !== "/login") {
    // The page leaves before the cache is emptied: it would ask for its data again.
    void router
      .navigate({
        to: "/login",
        search: { signedOut: true },
        replace: true,
        ignoreBlocker: true,
      })
      .then(() => forgetSessionData(queryClient));
  }
  return true;
}

/** Hears of a sign-out in another tab at once, or when this tab wakes up. */
export function watchSignOut(queryClient: QueryClient): () => void {
  const onStorage = (event: StorageEvent) => {
    if (isSignOutMark(event.key)) {
      followSignOut(queryClient);
    }
  };
  const onWake = () => {
    if (document.visibilityState === "visible") {
      followSignOut(queryClient);
    }
  };
  window.addEventListener("storage", onStorage);
  window.addEventListener("pageshow", onWake);
  window.addEventListener("focus", onWake);
  document.addEventListener("visibilitychange", onWake);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener("pageshow", onWake);
    window.removeEventListener("focus", onWake);
    document.removeEventListener("visibilitychange", onWake);
  };
}
