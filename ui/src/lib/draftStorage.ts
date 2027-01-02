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
 * Storage can be missing or full; then the page's memory holds the draft under the same rules,
 * which is enough to sign in again with a password. A reload loses it, so `writeKept` says so.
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

type Store = Pick<Storage, "length" | "key" | "getItem" | "setItem" | "removeItem">;

function storage(): Store | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

/** What the browser had no room for; gone with the page. */
const held = new Map<string, string>();
const memory: Store = {
  get length() {
    return held.size;
  },
  key: (index) => [...held.keys()][index] ?? null,
  getItem: (key) => held.get(key) ?? null,
  setItem: (key, text) => void held.set(key, text),
  removeItem: (key) => void held.delete(key),
};

function keys(store: Store): string[] {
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
function ageOf(store: Store, key: string): number {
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
    const key = keyOf(owner, area, id);
    const kept = parsed(memory.getItem(key) ?? storage()?.getItem(key) ?? null);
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
function makeRoomFor(store: Store, key: string, texts: readonly string[]): boolean {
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

/** Only the latest few of an area stay; `mine` is the one just written. */
function dropOldest(store: Store, area: DraftArea, mine: string): void {
  const others = keys(store)
    .filter((key) => key !== mine && areaOf(key) === area)
    .map((key) => ({ key, at: ageOf(store, key) }))
    .sort((a, b) => b.at - a.at);
  for (const old of others.slice(MAX_KEPT_DRAFTS - 1)) {
    store.removeItem(old.key);
  }
}

/**
 * Keeps `draft` at a place, or forgets it with `null`. `leaner` is kept instead where there is no
 * room for `draft`. False when the browser keeps neither: a reload would lose the draft, which
 * only the page's memory holds then. Also false, with nothing held, when its person signed out in
 * another tab. No earlier state stays at the place, or it would come back as the latest.
 */
export function writeKept(
  owner: DraftOwner,
  area: DraftArea,
  id: string,
  draft: object | null,
  leaner?: object,
): boolean {
  const store = storage();
  const mine = keyOf(owner, area, id);
  memory.removeItem(mine);
  try {
    if (draft === null || signedOutElsewhere(owner.userId)) {
      store?.removeItem(mine);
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
    if (store !== null && makeRoomFor(store, mine, texts)) {
      dropOldest(store, area, mine);
      return true;
    }
    store?.removeItem(mine);
    memory.setItem(mine, texts[0] ?? "");
    dropOldest(memory, area, mine);
  } catch {
    // A draft that cannot be written as text, or a storage that refuses everything.
  }
  return false;
}

function forget(which: (key: string, store: Store) => boolean): void {
  for (const store of [memory, storage()]) {
    try {
      if (store !== null) {
        for (const key of keys(store).filter((name) => which(name, store))) {
          store.removeItem(key);
        }
      }
    } catch {
      // Nothing more to do.
    }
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
