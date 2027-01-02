/**
 * Small preferences in localStorage. Access can throw (privacy modes, blocked storage, quota), and a
 * preference that cannot be saved must never break the page, so failures never throw.
 */

export function readPreference(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** False when it was not stored: the choice then applies for this page view only. */
export function writePreference(key: string, value: string): boolean {
  try {
    window.localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

/** What this tab alone remembers (session storage): it survives a reload, not the tab. */
export function readTabChoice(key: string): string | null {
  try {
    return window.sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

/** False when it was not stored; an earlier choice of this tab is gone then too. */
export function writeTabChoice(key: string, value: string): boolean {
  try {
    window.sessionStorage.setItem(key, value);
    return true;
  } catch {
    try {
      window.sessionStorage.removeItem(key);
    } catch {
      // Refused altogether: there is none.
    }
    return false;
  }
}

/** Prefixes of preferences earlier versions stored and nothing reads any more. */
const RETIRED_PREFIXES = [
  // Whether the dashboard rail was folded away; the rail no longer folds.
  "kalzit.dashboardRail.",
];

/** Removes retired preferences once at app start, so they do not linger in the browser. */
export function removeRetiredPreferences(): void {
  try {
    const storage = window.localStorage;
    const retired: string[] = [];
    for (let index = 0; index < storage.length; index++) {
      const key = storage.key(index);
      if (key !== null && RETIRED_PREFIXES.some((prefix) => key.startsWith(prefix))) {
        retired.push(key);
      }
    }
    for (const key of retired) {
      storage.removeItem(key);
    }
  } catch {
    // Blocked storage holds nothing to clean up that matters.
  }
}
