import { describe, expect, it } from "vitest";
import { CHROMIUM_ONLY } from "./glitches";
import { limitsOf, SWEEP_LIMITS } from "./sweep-limits";

/** The limits of 2026-12-22, by engine. Take entries out; add none. */
const AT_MOST: readonly string[] = [
  "firefox: drawn graphs (graph canvas, graph most important nodes)",
  "firefox: axe's rules",
  "firefox: the mobile viewport",
  "firefox: layout shifts",
  "webkit: layout shifts",
  "firefox: long frames",
  "webkit: long frames",
  "chromium: a public exploration behind a valid link",
  "firefox: a public exploration behind a valid link",
  "webkit: a public exploration behind a valid link",
];

describe("the limits of the UI sweep", () => {
  it("only shrink", () => {
    const now = SWEEP_LIMITS.flatMap((one) => one.engines.map((name) => `${name}: ${one.what}`));
    expect(now.filter((one) => !AT_MOST.includes(one))).toEqual([]);
  });

  it("each have a reason", () => {
    expect(SWEEP_LIMITS.filter((one) => one.reason.trim().length < 20)).toEqual([]);
  });

  it("name every glitch category the other engines cannot see, and none for Chromium", () => {
    const entries = (browser: string) =>
      limitsOf(browser).flatMap((one) => (one.entryType === undefined ? [] : [one.entryType]));
    expect(entries("webkit")).toEqual(CHROMIUM_ONLY.map((one) => one.entryType));
    expect(entries("firefox")).toEqual(CHROMIUM_ONLY.map((one) => one.entryType));
    expect(entries("chromium")).toEqual([]);
  });
});
