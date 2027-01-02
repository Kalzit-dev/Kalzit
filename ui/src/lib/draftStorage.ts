import { readPreference, writePreference } from "./storage";

/**
 * Unsaved work of every area, kept in this tab's session storage: the one place for it, so the
 * same rules hold for a dashboard, a comment and a query in Explore. An entry belongs to one
 * account in one organization and is only ever read for that owner.
 *
 * - A reload, or a session that ended by itself, keeps it: signed in again, the person goes on.
 * - Signing in as someone else drops what other accounts left (`beginDrafts`).
 * - Signing out on purpose drops everything here and the person's drafts in every other tab, also
 *   in one that hears of it later (`signOutDrafts`).
 * - After seven days a draft is gone.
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
/** How long a draft waits for its person. */
export const KEPT_FOR_MS = 7 * 24 * 60 * 60 * 1000;

/** In the browser's storage, per account: a mark that is new after each sign-out on purpose. */
const SIGNED_OUT = "kalzit.signedOut.";
const markOf = (userId: string) => readPreference(SIGNED_OUT + userId) ?? "";
/** The mark at which this tab knew an account signed in; `null` once it is open for another. */
const known = new Map<string, string | null>();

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

/** Whether an entry of `userId` was made before they last signed out, or is too old to come back. */
function isOver(userId: string, entry: Record<string, unknown>): boolean {
  const mark = markOf(userId);
  return (
    (mark !== "" && (entry.mark ?? "") !== mark) ||
    typeof entry.at !== "number" ||
    Date.now() - entry.at > KEPT_FOR_MS
  );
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
    return kept?.userId === owner.userId &&
      kept.orgId === owner.orgId &&
      !isOver(owner.userId, kept)
      ? kept
      : null;
  } catch {
    return null;
  }
}

/**
 * Stores the first of `texts` there is room for at `key`; when there is none, the oldest drafts of every
 * area make way.
 */
function makeRoomFor(store: Storage, key: string, texts: readonly string[]): boolean {
  const others = keys(store)
    .filter((other) => other !== key)
    .sort((a, b) => ageOf(store, b) - ageOf(store, a));
  for (;;) {
    for (const text of texts) {
      try {
        store.setItem(key, text);
        return true;
      } catch {
        // No room for it.
      }
    }
    const oldest = others.pop();
    if (oldest === undefined) {
      return false;
    }
    store.removeItem(oldest);
  }
}

/**
 * Keeps `draft` at a place, or forgets it with `null`. `leaner` is kept instead where there is no
 * room for `draft`. False when neither could be kept, or its person signed out in another tab;
 * then nothing is left at the place: an earlier state must not come back as the latest.
 */
export function writeKept(
  owner: DraftOwner,
  area: DraftArea,
  id: string,
  draft: object | null,
  leaner?: object,
): boolean {
  const store = storage();
  if (store === null) {
    return false;
  }
  const mine = keyOf(owner, area, id);
  try {
    if (draft === null || signedOutElsewhere(owner.userId)) {
      store.removeItem(mine);
      return draft === null;
    }
    const mark = markOf(owner.userId);
    const made = {
      userId: owner.userId,
      orgId: owner.orgId,
      at: Date.now(),
      ...(mark === "" ? {} : { mark }),
    };
    const texts = [draft, ...(leaner === undefined ? [] : [leaner])].map((one) =>
      JSON.stringify({ ...one, ...made }),
    );
    if (!makeRoomFor(store, mine, texts)) {
      store.removeItem(mine);
      return false;
    }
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

function forget(which: (key: string, store: Storage) => boolean): void {
  try {
    const store = storage();
    if (store !== null) {
      for (const key of keys(store).filter((name) => which(name, store))) {
        store.removeItem(key);
      }
    }
  } catch {
    // Nothing more to do.
  }
}

/** Signing out on purpose: nothing `userId` typed stays, here or in the other tabs. */
export function signOutDrafts(userId: string | undefined): void {
  if (userId !== undefined) {
    writePreference(SIGNED_OUT + userId, String(Date.now()));
  }
  forget(() => true);
}

/** Whether a change of this browser's storage was somebody signing out. */
export const isSignOutMark = (key: string | null) => key?.startsWith(SIGNED_OUT) === true;

/**
 * `userId` is signed in: what other accounts left in this tab goes, and what this one left before
 * signing out. Answers whether they signed out since this tab last knew them signed in.
 */
export function beginDrafts(userId: string): boolean {
  const ended = signedOutElsewhere(userId);
  known.set(userId, markOf(userId));
  forget((key) => !key.startsWith(`${PREFIX}${userId}.`));
  dropEndedDrafts();
  return ended;
}

/** Another account has signed in: nothing of `userId` is kept from now on. */
export function endDrafts(userId: string): void {
  known.set(userId, null);
  forget((key) => key.startsWith(`${PREFIX}${userId}.`));
}

/** Whether `userId` signed out on purpose in another tab since this one knew them signed in. */
export function signedOutElsewhere(userId: string): boolean {
  const seen = known.get(userId);
  if (seen === undefined) {
    known.set(userId, markOf(userId));
    return false;
  }
  const mark = markOf(userId);
  return seen === null || (mark !== "" && mark !== seen);
}

/** Drops what nobody gets back: made before its person signed out, or too long ago. */
export function dropEndedDrafts(): void {
  forget((key, store) => {
    try {
      const entry = parsed(store.getItem(key));
      return entry === null || typeof entry.userId !== "string" || isOver(entry.userId, entry);
    } catch {
      return true;
    }
  });
}

/**
 * Whether a navigation is the way to the sign-in page after the session ended by itself. A page
 * whose work is kept here asks nothing then: signed in again, the person finds it as it was.
 */
export function signsInAgain(next: { pathname: string; search: object }): boolean {
  return next.pathname === "/login" && "expired" in next.search && next.search.expired === true;
}
