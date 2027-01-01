import { describe, expect, it } from "vitest";
import { de } from "../src/i18n/de";
import { en } from "../src/i18n/en";

/** Every leaf of a catalog as `path = text`. */
function leaves(value: unknown, path = ""): [string, string][] {
  if (typeof value === "string") return [[path, value]];
  return Object.entries(value as Record<string, unknown>).flatMap(([key, child]) =>
    leaves(child, path === "" ? key : `${path}.${key}`),
  );
}

describe("the site's texts", () => {
  const enLeaves = new Map(leaves(en));
  const deLeaves = new Map(leaves(de));

  it("have the same keys in both languages, none empty", () => {
    expect([...deLeaves.keys()].sort()).toEqual([...enLeaves.keys()].sort());
    expect([...enLeaves, ...deLeaves].filter(([, text]) => text.trim() === "")).toEqual([]);
  });

  it("keep the placeholders of each text", () => {
    const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    for (const [key, text] of enLeaves) {
      expect(placeholders(deLeaves.get(key) ?? ""), key).toEqual(placeholders(text));
    }
  });

  it("speak to the reader with du in German, never Sie", () => {
    // Formal address in the middle of a sentence; at its start "Sie" is "it" (die Seite).
    const formal = [...deLeaves].filter(([, text]) =>
      /(?<![.!?:]\s|^)\b(Sie|Ihnen|Ihr|Ihre[nmrs]?)\b/.test(text),
    );
    expect(formal).toEqual([]);
  });

  it("use typographic quotes and apostrophes", () => {
    const straight = [...enLeaves, ...deLeaves].filter(([, text]) => /["']/.test(text));
    expect(straight).toEqual([]);
  });
});
