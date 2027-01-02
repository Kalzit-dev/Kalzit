import { useBlocker } from "@tanstack/react-router";
import { useLayoutEffect, useRef } from "react";
import { ConfirmDialog } from "../components/Dialog";
import { type Translate, useI18n } from "../i18n/i18n";
import { signsInAgain } from "../lib/draftStorage";
import { hasBackGuard } from "../lib/useBackGuard";

/**
 * Asks before leaving a page with unsaved changes: a dialog for a move inside the app, the
 * browser's own question for a reload or a closed tab. `text` says what would be lost. Returns
 * the dialog to render (null while nothing is blocked) and `release`, for a move the page makes
 * on purpose right after a change (moving the item to the trash). A move that is no navigation
 * of the router yet (signing out) asks the same guard through `mayLeave` (shell/mayLeave.ts).
 * The editors with a `SaveBar` (components/SaveBar.tsx) pass their changed fields' count as
 * `dirty` and `unsavedText` as `text`. `stays` widens what counts as staying: the tabs of one
 * report share its unsaved changes, so moving between them asks nothing. `leaves` is the other
 * way round: a move within the page that drops what was typed (another kind of data source).
 * `kept` keeps the work in the tab (lib/draftStorage.ts) and answers whether it is there: the way
 * to the sign-in page after the session ended then asks nothing. With `unload` off a reload or a
 * closed tab asks nothing either. A session that ended is no way of staying: what could not be
 * kept is asked about then, whatever `stays` says. `holds` is for a page that holds more worth
 * keeping than it asks about: that is kept as well, and where it cannot be, nobody is asked.
 */
export function useLeaveGuard(
  dirty: boolean,
  text: string,
  labels?: { title: string; confirm: string; cancel: string },
  stays?: (current: string, next: string) => boolean,
  leaves?: (current: { search: object }, next: { search: object }) => boolean,
  kept?: () => boolean,
  unload = true,
  holds = dirty,
) {
  const { t } = useI18n();
  // Read when a navigation starts, so a save that just cleared it lets the move through.
  const dirtyRef = useRef(dirty);
  const holdsRef = useRef(holds);
  useLayoutEffect(() => {
    dirtyRef.current = dirty;
    holdsRef.current = holds;
  }, [dirty, holds]);
  const blocker = useBlocker({
    // Moving within the page (another section of it) keeps what was typed.
    shouldBlockFn: ({ current, next, action }) => {
      const expired = signsInAgain(next);
      const safe = (dirtyRef.current || holdsRef.current) && expired && kept?.() === true;
      return (
        dirtyRef.current &&
        !safe &&
        // Back closes what lies on the page first (useBackGuard); a link still asks.
        (action === "PUSH" || action === "REPLACE" || !hasBackGuard()) &&
        (current.pathname === next.pathname
          ? leaves?.(current, next) === true
          : expired || stays?.(current.pathname, next.pathname) !== true)
      );
    },
    enableBeforeUnload: () => unload && dirtyRef.current,
    withResolver: true,
  });
  const release = () => {
    dirtyRef.current = false;
    holdsRef.current = false;
  };
  if (blocker.status !== "blocked") {
    return { dialog: null, release };
  }
  const dialog = (
    <ConfirmDialog
      title={labels?.title ?? t("dashboards.leave.title")}
      confirmLabel={labels?.confirm ?? t("dashboards.leave.confirm")}
      cancelLabel={labels?.cancel}
      onCancel={() => blocker.reset()}
      onConfirm={() => blocker.proceed()}
      // A second Back must reach the blocker: answered by the dialog, it would go forward twice.
      backGuard={false}
    >
      {text}
    </ConfirmDialog>
  );
  return { dialog, release };
}

/** What an editor with a SaveBar says it would lose: "Deine 2 Änderungen sind noch nicht gespeichert und gehen verloren." */
export function unsavedText(t: Translate, count: number): string {
  return count === 1 ? t("common.leave.lostOne") : t("common.leave.lostMany", { count });
}
