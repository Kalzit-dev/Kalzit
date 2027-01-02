import { afterEach, expect, it, vi } from "vitest";
import {
  forgetAllDrafts,
  forgetDraftsOfOthers,
  MAX_KEPT_DRAFTS,
  readKept,
  writeKept,
} from "./draftStorage";

const anna = { userId: "u1", orgId: "o1" };
const ben = { userId: "u2", orgId: "o1" };

afterEach(() => {
  vi.restoreAllMocks();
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
  forgetDraftsOfOthers("u1");
  expect(readKept(anna, "dashboard", "d1")).not.toBeNull();
  expect(readKept(ben, "comments", "d1")).toBeNull();
  forgetAllDrafts();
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
