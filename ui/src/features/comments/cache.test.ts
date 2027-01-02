import { describe, expect, it } from "vitest";
import type { CommentList, CommentThread } from "./api";
import { placeThread } from "./cache";
import { fakeComment, fakeThread } from "./test/fakeComments";

const at = (id: string, createdAt: number, rest: Partial<CommentThread> = {}) =>
  fakeThread(id, [fakeComment(id, id, { createdAt })], rest);
const data = (nextCursor: string | null, ...items: CommentThread[]) => ({
  pages: [
    {
      items,
      nextCursor,
      counts: { open: 0, resolved: 0, panels: {} },
      mayWrite: true,
      readOnly: null,
      mayModerate: false,
    } satisfies CommentList,
  ],
  pageParams: [null],
});
const ids = (value: ReturnType<typeof placeThread>) =>
  value.pages.flatMap((page) => page.items.map((item) => item.id));
const OPEN = { state: "open", panelId: null } as const;

describe("a changed thread in the lists", () => {
  it("replaces the thread, and takes it out once it is resolved or gone", () => {
    const list = data(null, at("b", 2), at("a", 1));
    const changed = at("a", 1, { panelId: "p1" });
    expect(placeThread(list, OPEN, "a", changed).pages[0]?.items[1]).toBe(changed);
    expect(ids(placeThread(list, OPEN, "a", at("a", 1, { resolvedAt: 5 })))).toEqual(["b"]);
    expect(ids(placeThread(list, OPEN, "a", null))).toEqual(["b"]);
  });

  it("puts a thread the list did not have in its place by time", () => {
    const list = data(null, at("c", 3), at("a", 1));
    expect(ids(placeThread(list, OPEN, "b", at("b", 2)))).toEqual(["c", "b", "a"]);
    expect(ids(placeThread(list, OPEN, "0", at("0", 0)))).toEqual(["c", "a", "0"]);
  });

  it("leaves one that is older than what is loaded to its own page", () => {
    const list = data("more", at("c", 3), at("b", 2));
    expect(ids(placeThread(list, OPEN, "a", at("a", 1)))).toEqual(["c", "b"]);
  });

  it("keeps the threads of other panels out of a panel's list", () => {
    const list = data(null);
    const filter = { state: "open", panelId: "p1" } as const;
    expect(ids(placeThread(list, filter, "a", at("a", 1, { panelId: "p2" })))).toEqual([]);
  });
});
