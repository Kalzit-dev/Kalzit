import { describe, expect, it } from "vitest";
import {
  LONGEST_PATIENCE_MS,
  patienceAfterAnswer,
  patienceAfterLost,
  RUN_LOST_AFTER_MS,
} from "./patience";

describe("how long a public panel's queries may run", () => {
  it("doubles after each run given up, up to the longest an answer can take", () => {
    const minutes: number[] = [];
    let patience = RUN_LOST_AFTER_MS;
    for (let lost = 0; lost < 8; lost += 1) {
      patience = patienceAfterLost(patience);
      minutes.push(Math.floor(patience / 60_000));
    }
    expect(minutes).toEqual([10, 20, 40, 80, 120, 120, 120, 120]);
    expect(patience).toBe(7_210_000);
  });

  it("is twice what an answered run took, never under five minutes", () => {
    expect(patienceAfterAnswer(200)).toBe(RUN_LOST_AFTER_MS);
    // An answer from before this run, still kept.
    expect(patienceAfterAnswer(-5_000)).toBe(RUN_LOST_AFTER_MS);
    expect(patienceAfterAnswer(8 * 60_000)).toBe(16 * 60_000);
    expect(patienceAfterAnswer(3 * 3_600_000)).toBe(LONGEST_PATIENCE_MS);
  });
});
