/**
 * Unsaved work of every area, kept in this tab's session storage: the one place for it, so the
 * same rules hold for a dashboard, a comment and a query in Explore. An entry belongs to one
 * account in one organization and is only ever read for that owner.
 *
 * - A reload, or a session that ended by itself, keeps it: signed in again, the person goes on.
 * - Signing in as someone else drops what other accounts left (`forgetDraftsOfOthers`).
 * - Signing out on purpose drops everything (`forgetAllDrafts`).
 *
 * Storage can be missing or full; then nothing is kept, and `writeKept` says so.
 */
export type DraftArea = "dashboard" | "comments" | "explore";

/** Whose draft it is: the account and organization it was made in. */
export interface DraftOwner {
  userId: string;
  orgId: string;
}

const PREFIX = "kalzit.draft.";
/** Drafts kept at most in one area; the oldest go first. */
export const MAX_KEPT_DRAFTS = 5;

/** Dashboards carry no area in their key, as before there were others: open tabs keep theirs. */
const placeOf = (area: DraftArea, id: string) => (area === "dashboard" ? id : `${area}:${id}`);

const keyOf = (owner: DraftOwner, area: DraftArea, id: string) =>
  `${PREFIX}${owner.userId}.${owner.orgId}.${placeOf(area, id)}`;

function areaOf(key: string): DraftArea {
  const place = key.slice(key.lastIndexOf(".") + 1);
  return place.startsWith("comments:")
    ? "comments"
    : place.startsWith("explore:")
      ? "explore"
      : "dashboard";
}

function storage(): Storage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

function keys(store: Storage): string[] {
  const found: string[] = [];
  for (let i = 0; i < store.length; i++) {
    const name = store.key(i);
    if (name?.startsWith(PREFIX)) {
      found.push(name);
    }
  }
  return found;
}

function parsed(raw: string | null): Record<string, unknown> | null {
  const value: unknown = raw === null ? null : JSON.parse(raw);
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : null;
}

/** When an entry was written, for keeping only the latest. */
function ageOf(store: Storage, key: string): number {
  try {
    const at = parsed(store.getItem(key))?.at;
    return typeof at === "number" ? at : 0;
  } catch {
    return 0;
  }
}

/**
 * What is kept at a place, or null. Another account or organization never gets it. The caller
 * checks the shape: it may have been written by an earlier version.
 */
export function readKept(
  owner: DraftOwner,
  area: DraftArea,
  id: string,
): Record<string, unknown> | null {
  try {
    const kept = parsed(storage()?.getItem(keyOf(owner, area, id)) ?? null);
    return kept?.userId === owner.userId && kept.orgId === owner.orgId ? kept : null;
  } catch {
    return null;
  }
}

/** Keeps `draft` at a place, or forgets it with `null`. False when it could not be kept. */
export function writeKept(
  owner: DraftOwner,
  area: DraftArea,
  id: string,
  draft: object | null,
): boolean {
  const store = storage();
  if (store === null) {
    return false;
  }
  const mine = keyOf(owner, area, id);
  try {
    if (draft === null) {
      store.removeItem(mine);
      return true;
    }
    store.setItem(
      mine,
      JSON.stringify({ ...draft, userId: owner.userId, orgId: owner.orgId, at: Date.now() }),
    );
  } catch {
    return false;
  }
  const others = keys(store)
    .filter((key) => key !== mine && areaOf(key) === area)
    .map((key) => ({ key, at: ageOf(store, key) }))
    .sort((a, b) => b.at - a.at);
  for (const old of others.slice(MAX_KEPT_DRAFTS - 1)) {
    store.removeItem(old.key);
  }
  return true;
}

function forget(which: (key: string) => boolean): void {
  try {
    const store = storage();
    if (store !== null) {
      for (const key of keys(store).filter(which)) {
        store.removeItem(key);
      }
    }
  } catch {
    // Nothing more to do.
  }
}

/** Signing out on purpose: nothing typed stays in this tab. */
export function forgetAllDrafts(): void {
  forget(() => true);
}

/** `userId` is signed in: what every other account left in this tab goes. */
export function forgetDraftsOfOthers(userId: string): void {
  forget((key) => !key.startsWith(`${PREFIX}${userId}.`));
}

/**
 * Whether a navigation is the way to the sign-in page after the session ended by itself. A page
 * whose work is kept here asks nothing then: signed in again, the person finds it as it was.
 */
export function signsInAgain(next: { pathname: string; search: object }): boolean {
  return next.pathname === "/login" && "expired" in next.search && next.search.expired === true;
}
