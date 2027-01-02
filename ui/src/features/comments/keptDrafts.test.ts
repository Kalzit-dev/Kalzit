import { QueryClient } from "@tanstack/react-query";
import { expect, it, vi } from "vitest";
import { forgetAccountData, forgetSessionData, keepDraftsOf } from "../../api/auth";
import { keptDrafts } from "./drafts";
import { kept } from "./keptDrafts";

it("keeps what was typed while the tab is open, and forgets it on sign-out", () => {
  const typed = { text: "Not sent yet", mentions: [] };
  keptDrafts("u1", "o1", "d1").set("dashboard", { draft: typed });
  expect(keptDrafts("u1", "o1", "d1").get("dashboard").draft).toBe(typed);
  forgetAccountData(new QueryClient(), "u1");
  expect(keptDrafts("u1", "o1", "d1").get("dashboard").draft).toBeNull();
});

it("keeps them over a session that ended, for the same person and nobody else", () => {
  const typed = { text: "Half a thought", mentions: [] };
  keptDrafts("u1", "o1", "d1").set("dashboard", { draft: typed, sending: null });
  forgetSessionData(new QueryClient());
  // The page was loaded anew, as after a sign-in through a provider.
  kept.clear();
  keepDraftsOf("u1");
  expect(keptDrafts("u1", "o1", "d1").get("dashboard").draft).toEqual(typed);
  expect(keptDrafts("u1", "o2", "d1").get("dashboard").draft).toBeNull();
  keepDraftsOf("u2");
  expect(keptDrafts("u1", "o1", "d1").get("dashboard").draft).toBeNull();
});

it("asks before a reload while the browser did not take the latest text", () => {
  const asks = () => {
    const event = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  };
  const drafts = keptDrafts("u1", "o1", "d1");
  const full = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new DOMException("full", "QuotaExceededError");
  });
  drafts.set("dashboard", { draft: { text: "No room", mentions: [] } });
  expect(asks()).toBe(true);
  full.mockRestore();
  drafts.set("dashboard", { draft: { text: "Room again", mentions: [] } });
  expect(asks()).toBe(false);
});
