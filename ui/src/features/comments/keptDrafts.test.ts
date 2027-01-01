import { QueryClient } from "@tanstack/react-query";
import { expect, it } from "vitest";
import { forgetAccountData } from "../../api/auth";
import { keptDrafts } from "./drafts";

it("keeps what was typed while the tab is open, and forgets it on sign-out", () => {
  const typed = { text: "Not sent yet", mentions: [] };
  keptDrafts("u1", "o1", "d1").set("dashboard", { draft: typed });
  expect(keptDrafts("u1", "o1", "d1").get("dashboard").draft).toBe(typed);
  forgetAccountData(new QueryClient());
  expect(keptDrafts("u1", "o1", "d1").get("dashboard").draft).toBeNull();
});
