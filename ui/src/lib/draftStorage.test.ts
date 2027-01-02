import { afterEach, describe, expect, it, vi } from "vitest";
import {
  beginDrafts,
  dropEndedDrafts,
  endDrafts,
  KEPT_FOR_MS,
  MAX_KEPT_DRAFTS,
  readKept,
  signOutDrafts,
  writeKept,
} from "./draftStorage";

const anna = { userId: "u1", orgId: "o1" };
const ben = { userId: "u2", orgId: "o1" };

afterEach(() => {
  vi.restoreAllMocks();
  // Also what the page's memory holds.
  signOutDrafts(undefined);
  window.sessionStorage.clear();
});

it("gives a draft back only to its account, organization and area", () => {
  expect(writeKept(anna, "explore", "a1", { text: "SELECT 1" })).toBe(true);
  expect(readKept(anna, "explore", "a1")).toMatchObject({ text: "SELECT 1" });
  expect(readKept(ben, "explore", "a1")).toBeNull();
  expect(readKept({ userId: "u1", orgId: "o2" }, "explore", "a1")).toBeNull();
  expect(readKept(anna, "dashboard", "a1")).toBeNull();
  writeKept(anna, "explore", "a1", null);
  expect(readKept(anna, "explore", "a1")).toBeNull();
});

it("drops the drafts of others when someone signs in, and all on signing out", () => {
  writeKept(anna, "dashboard", "d1", { text: "a" });
  writeKept(ben, "comments", "d1", { text: "b" });
  beginDrafts("u1");
  expect(readKept(anna, "dashboard", "d1")).not.toBeNull();
  expect(readKept(ben, "comments", "d1")).toBeNull();
  signOutDrafts("u1");
  expect(window.sessionStorage).toHaveLength(0);
});

it("keeps the latest few of each area, apart from the other areas", () => {
  writeKept(anna, "dashboard", "d1", { text: "a" });
  let now = 1;
  vi.spyOn(Date, "now").mockImplementation(() => now++);
  for (let i = 0; i <= MAX_KEPT_DRAFTS; i++) {
    writeKept(anna, "explore", `a${i}`, { text: `${i}` });
  }
  expect(readKept(anna, "explore", "a0")).toBeNull();
  expect(readKept(anna, "explore", "a1")).not.toBeNull();
  expect(readKept(anna, "dashboard", "d1")).not.toBeNull();
});

it("says when a draft could not be kept", () => {
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new DOMException("full", "QuotaExceededError");
  });
  expect(writeKept(anna, "explore", "a1", { text: "x" })).toBe(false);
});

/** What another tab does when `userId` signs out there: only the browser's storage is shared. */
const signOutInAnotherTab = (userId: string) =>
  window.localStorage.setItem(`kalzit.signedOut.${userId}`, `another ${Math.random()}`);

it("drops and refuses a person's drafts once they signed out in another tab", () => {
  beginDrafts("u1");
  writeKept(anna, "dashboard", "d1", { text: "a" });
  signOutInAnotherTab("u1");
  expect(readKept(anna, "dashboard", "d1")).toBeNull();
  // A change that was still waiting to be written.
  expect(writeKept(anna, "dashboard", "d1", { text: "b" })).toBe(false);
  expect(window.sessionStorage).toHaveLength(0);
  // Signed in again the tab keeps new work, and knows that the earlier sign-in is over.
  expect(beginDrafts("u1")).toBe(true);
  expect(writeKept(anna, "dashboard", "d1", { text: "c" })).toBe(true);
  expect(readKept(anna, "dashboard", "d1")).toMatchObject({ text: "c" });
});

it("leaves the drafts of a person when somebody else signs out", () => {
  beginDrafts("u1");
  writeKept(anna, "dashboard", "d1", { text: "a" });
  signOutInAnotherTab("u2");
  dropEndedDrafts();
  expect(readKept(anna, "dashboard", "d1")).not.toBeNull();
});

it("keeps nothing of an account any more once the tab is another one's", () => {
  beginDrafts("u1");
  writeKept(anna, "dashboard", "d1", { text: "a" });
  endDrafts("u1");
  expect(writeKept(anna, "dashboard", "d1", { text: "b" })).toBe(false);
  expect(window.sessionStorage).toHaveLength(0);
  beginDrafts("u1");
});

it("forgets a draft after seven days", () => {
  const now = vi.spyOn(Date, "now").mockReturnValue(1_000);
  writeKept(anna, "dashboard", "d1", { text: "a" });
  now.mockReturnValue(1_000 + KEPT_FOR_MS);
  expect(readKept(anna, "dashboard", "d1")).not.toBeNull();
  now.mockReturnValue(1_001 + KEPT_FOR_MS);
  expect(readKept(anna, "dashboard", "d1")).toBeNull();
  dropEndedDrafts();
  expect(window.sessionStorage).toHaveLength(0);
});

/** A browser with room for `room` drafts. */
function roomFor(room: number) {
  const set = Storage.prototype.setItem;
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key, text) {
    if (this === window.sessionStorage && this.getItem(key) === null && this.length >= room) {
      throw new DOMException("full", "QuotaExceededError");
    }
    set.call(this, key, text);
  });
}

it("makes room for the newest draft by dropping the oldest of any area", () => {
  let now = 1;
  vi.spyOn(Date, "now").mockImplementation(() => now++);
  writeKept(anna, "explore", "old", { text: "1" });
  writeKept(anna, "comments", "newer", { text: "2" });
  roomFor(2);
  expect(writeKept(anna, "dashboard", "newest", { text: "3" })).toBe(true);
  expect(readKept(anna, "explore", "old")).toBeNull();
  expect(readKept(anna, "comments", "newer")).not.toBeNull();
  expect(readKept(anna, "dashboard", "newest")).not.toBeNull();
});

it("leaves no earlier state where the latest could not be kept", () => {
  writeKept(anna, "dashboard", "d1", { text: "earlier" });
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new DOMException("full", "QuotaExceededError");
  });
  expect(writeKept(anna, "dashboard", "d1", { text: "latest" })).toBe(false);
  expect(window.sessionStorage).toHaveLength(0);
  expect(readKept(anna, "dashboard", "d1")).toMatchObject({ text: "latest" });
});

describe("a draft the browser has no room for", () => {
  const full = () =>
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });

  it("is held by the page, for its owner only", () => {
    full();
    expect(writeKept(anna, "explore", "a1", { text: "SELECT 1" })).toBe(false);
    expect(readKept(anna, "explore", "a1")).toMatchObject({ text: "SELECT 1" });
    expect(readKept(ben, "explore", "a1")).toBeNull();
    beginDrafts("u1");
    expect(readKept(anna, "explore", "a1")).not.toBeNull();
    writeKept(anna, "explore", "a1", null);
    expect(readKept(anna, "explore", "a1")).toBeNull();
  });

  it("goes when someone else signs in, on signing out, and after seven days", () => {
    full();
    writeKept(anna, "explore", "a1", { text: "x" });
    beginDrafts("u2");
    expect(readKept(anna, "explore", "a1")).toBeNull();
    writeKept(anna, "explore", "a1", { text: "x" });
    signOutDrafts("u1");
    expect(readKept(anna, "explore", "a1")).toBeNull();
    const now = vi.spyOn(Date, "now").mockReturnValue(1_000);
    writeKept(anna, "explore", "a1", { text: "x" });
    expect(readKept(anna, "explore", "a1")).not.toBeNull();
    now.mockReturnValue(1_001 + KEPT_FOR_MS);
    expect(readKept(anna, "explore", "a1")).toBeNull();
  });

  it("is in the browser again with the next change there is room for", () => {
    const none = full();
    writeKept(anna, "explore", "a1", { text: "x" });
    none.mockRestore();
    expect(writeKept(anna, "explore", "a1", { text: "y" })).toBe(true);
    signOutDrafts(undefined);
    expect(readKept(anna, "explore", "a1")).toBeNull();
    writeKept(anna, "explore", "a1", { text: "z" });
    expect(readKept(anna, "explore", "a1")).toMatchObject({ text: "z" });
  });
});
