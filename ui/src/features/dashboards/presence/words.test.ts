import { describe, expect, it } from "vitest";
import type { PresentPerson } from "../../../api/generated/shapes";
import { bubblesFor } from "./bubbles";
import { doingWords } from "./words";

const MINUTE = 60_000;
const context = {
  t: (key: string, params?: Record<string, unknown>) =>
    params === undefined ? key : `${key}(${Object.values(params).join(",")})`,
  time: (ms: number) => `@${ms / MINUTE}`,
  now: 100 * MINUTE,
  panelTitle: (id: string) => (id === "p1" ? "Output" : undefined),
};
const person = (more: Partial<PresentPerson>): PresentPerson => ({
  id: "a",
  name: "A",
  state: "watching",
  since: 10 * MINUTE,
  phone: false,
  ...more,
});

describe("doingWords", () => {
  it.each([
    [{}, "presence.watchingSince(@10)"],
    [{ phone: true }, "presence.watchingSince(@10) · presence.onPhone"],
    [{ idleSince: 91 * MINUTE }, "presence.idleMinutes(9)"],
    [{ idleSince: 5 * MINUTE }, "presence.idleSince(@5)"],
    [{ state: "editing", panelId: "p1" }, "presence.editingSince(@10) · presence.panel(Output)"],
    // A panel only the draft has: nothing of it reaches who watches.
    [{ state: "editing", panelId: "p9" }, "presence.editingSince(@10)"],
    [
      { state: "editing", idleSince: 98 * MINUTE },
      "presence.editingSince(@10) · presence.idleMinutes(2)",
    ],
  ] as const)("%o", (more, words) => {
    expect(doingWords(person(more), context)).toBe(words);
  });
});

describe("bubblesFor", () => {
  it("shows fewer where the head is narrower", () => {
    expect([1700, 1240, 1239, 840, 700].map(bubblesFor)).toEqual([5, 5, 3, 3, 1]);
  });
});
