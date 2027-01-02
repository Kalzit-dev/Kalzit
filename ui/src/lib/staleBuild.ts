/**
 * A tab opened before an update asks for the code of the old version: its pages and their styles
 * were split into files named by their content, and the server now holds only the new ones. Such
 * a request fails, and a page loaded on first use would stay empty. The page loads anew once, to
 * get the new version's index; if the same failure comes back within a short while, it does not
 * reload again (no loop), and the error page says what happened, with a button to reload.
 */

/** Where the time of the last such reload is kept, for this tab only. */
export const RELOAD_MARK = "kalzit.reloadedForUpdate";

/**
 * A reload less than this long ago did not help: no second one. Long enough for a slow load of
 * the new index, short enough that a second update later in the same tab reloads again.
 */
export const RELOAD_WINDOW_MS = 60_000;

/**
 * What a browser or Vite says when a file of the build cannot be loaded: Chromium, Firefox and
 * Safari word a failed `import()` differently, and Vite's preload of a page's styles has its own.
 */
const STALE_MESSAGES = [
  "Failed to fetch dynamically imported module",
  "error loading dynamically imported module",
  "Importing a module script failed",
  "Unable to preload CSS",
];

/** Whether an error is a file of the build that could not be loaded (also inside a `cause`). */
export function isStaleBuildError(error: unknown): boolean {
  for (let current = error, depth = 0; current != null && depth < 5; depth += 1) {
    const message = (current as { message?: unknown }).message;
    if (typeof message === "string" && STALE_MESSAGES.some((text) => message.startsWith(text))) {
      return true;
    }
    current = (current as { cause?: unknown }).cause;
  }
  return false;
}

/** The mark the router's lazy pages set before they reload for a failed import, per message. */
const ROUTER_MARK = "tanstack_router_reload:";

/** Set while the browser leaves the page for another address (watchLeaving). */
let leaving = false;
/** The router's marks set to hold its reloads back while the page is left. */
const heldMarks = new Set<string>();

function releaseMarks(): void {
  for (const mark of heldMarks) {
    try {
      sessionStore()?.removeItem(mark);
    } catch {
      // Storage switched off meanwhile: nothing was kept.
    }
  }
  heldMarks.clear();
}

/** Whether the browser is on its way to another address (the address bar, a bookmark, a link). */
export function isLeaving(): boolean {
  return leaving;
}

/** Whether the browser has no connection: code that did not load then is no sign of an update. */
export function isOffline(): boolean {
  return navigator.onLine === false;
}

/**
 * Follows whether the page is being left. Firefox and Safari stop the page's own loads when the
 * person goes to another address, and code that was still on its way then fails like a file of an
 * older build. A reload for it would call off the way out and bring the old page back, so while
 * the page is being left nothing reloads by itself. The person may still stay (they stopped the
 * load, the address was a download): the next way inside the app ends it (the function returned).
 */
export function watchLeaving(target: Pick<Window, "addEventListener"> = window): () => void {
  const stay = () => {
    leaving = false;
    releaseMarks();
  };
  target.addEventListener("beforeunload", () => {
    leaving = true;
  });
  // The marks are the next page's, too, when it is one of Kalzit's: none stays behind.
  target.addEventListener("pagehide", releaseMarks);
  // Back from the browser's page cache.
  target.addEventListener("pageshow", (event) => {
    if ((event as PageTransitionEvent).persisted) stay();
  });
  return stay;
}

/**
 * Keeps the router's lazy pages from reloading for this failed import now:
 * they do so once by themselves, unless their mark is there already.
 */
function holdRouterReload(error: unknown): void {
  const message = (error as { message?: unknown } | undefined)?.message;
  const storage = sessionStore();
  if (typeof message !== "string" || storage === undefined) return;
  const mark = `${ROUTER_MARK}${message}`;
  try {
    if (storage.getItem(mark) !== null) return;
    storage.setItem(mark, "1");
    heldMarks.add(mark);
  } catch {
    // Without storage the router does not reload either.
  }
}

export interface ReloadDeps {
  storage?: Pick<Storage, "getItem" | "setItem"> | undefined;
  reload?: () => void;
  now?: () => number;
}

function sessionStore(): Pick<Storage, "getItem" | "setItem" | "removeItem"> | undefined {
  try {
    return typeof sessionStorage === "undefined" ? undefined : sessionStorage;
  } catch {
    // Storage switched off: no guard against a loop, so no reload either.
    return undefined;
  }
}

/**
 * Loads the page anew for a new version, unless that was just done in this tab. Answers whether
 * it reloads; without storage for the guard, without a connection (the browser's own error page
 * would take the app's place), or while the page is being left, it never does. The
 * router's own lazy pages reload once by themselves for a failed import: their mark counts as a
 * reload just done.
 */
export function reloadForNewBuild(error?: unknown, deps: ReloadDeps = {}): boolean {
  const storage = "storage" in deps ? deps.storage : sessionStore();
  const reload = deps.reload ?? (() => window.location.reload());
  const now = (deps.now ?? Date.now)();
  if (storage === undefined || leaving || isOffline()) {
    return false;
  }
  try {
    const last = Number(storage.getItem(RELOAD_MARK) ?? "");
    if (Number.isFinite(last) && last > 0 && now - last < RELOAD_WINDOW_MS) {
      return false;
    }
    const message = (error as { message?: unknown } | undefined)?.message;
    if (typeof message === "string" && storage.getItem(`${ROUTER_MARK}${message}`)) {
      return false;
    }
    storage.setItem(RELOAD_MARK, String(now));
  } catch {
    return false;
  }
  reload();
  return true;
}

/** The part of the router's history that holds the pages' leave guards. */
export interface GuardedHistory {
  _getBlockers: () => readonly { enableBeforeUnload?: (() => boolean) | boolean }[];
}

/**
 * Whether a page holds unsaved changes: one of its leave guards (`useBlocker`, `useLeaveGuard`)
 * would ask before a reload. Such a page never reloads by itself; the person reloads when ready.
 */
export function hasUnsavedChanges(history: GuardedHistory): boolean {
  try {
    return history
      ._getBlockers()
      .some(({ enableBeforeUnload }) =>
        typeof enableBeforeUnload === "function"
          ? enableBeforeUnload()
          : enableBeforeUnload === true,
      );
  } catch {
    // A guard that cannot answer counts as one holding changes.
    return true;
  }
}

/**
 * Vite reports a failed load of a page's code or styles as `vite:preloadError` before the import
 * fails. While a navigation waits for that page, reloading there gets the new version before
 * the page notices. A preload on hover, or a piece of a page (a dialog), does not reload under
 * the person's pointer: its import fails as usual, the navigation that follows asks again and
 * reloads then, and a piece offers to try again. When the guard holds the reload back, the
 * import fails and the error page shows (pages/StatusPages.tsx). While the page is being left
 * or there is no connection, nothing reloads (watchLeaving, isOffline).
 */
export function installStaleBuildReload(
  /** A navigation waits for the page, and nothing on the current page is unsaved. */
  isNavigating: () => boolean,
  target: Pick<Window, "addEventListener"> = window,
  deps: ReloadDeps = {},
): void {
  target.addEventListener("vite:preloadError", (event) => {
    const payload = (event as Event & { payload?: unknown }).payload;
    if (leaving || isOffline()) {
      holdRouterReload(payload);
      return;
    }
    if (!isNavigating()) {
      return;
    }
    if (reloadForNewBuild(payload, deps)) {
      event.preventDefault();
    }
  });
}
