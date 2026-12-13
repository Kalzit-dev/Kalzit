import { describe, expect, it } from "vitest";
import { emptied, errorAnswer, isPageData, STATES, stateConsole } from "./states";
import {
  contextOptions,
  showsTheme,
  themeSettings,
  themeSpec,
  themeVariants,
  variantKey,
  variantsOf,
  WIDTHS,
} from "./variants";

describe("variants", () => {
  it("reads the themes from src/theme/theme.ts: seven themes and forced colors", () => {
    expect(themeVariants()).toEqual({
      light: ["light", "paper", "calcite"],
      dark: ["dark", "graphite", "night"],
    });
    expect(themeSettings()).toEqual([
      "light",
      "paper",
      "calcite",
      "dark",
      "graphite",
      "night",
      "contrast",
      "forced-colors",
    ]);
  });

  it("refuses a theme list it cannot read", () => {
    expect(() => themeVariants("export const OTHER = [];")).toThrow(/LIGHT_VARIANTS not found/);
  });

  it("has the five widths of the plan", () => {
    expect(WIDTHS).toEqual([360, 768, 1280, 2560, 3440]);
  });

  it("makes every combination in a fixed order, with the height of each width", () => {
    const variants = variantsOf({
      themes: ["light", "night"],
      widths: [360, 3440],
      languages: ["en", "de"],
    });
    expect(variants.map(variantKey)).toEqual([
      "light-en-360",
      "light-en-3440",
      "light-de-360",
      "light-de-3440",
      "night-en-360",
      "night-en-3440",
      "night-de-360",
      "night-de-3440",
    ]);
    expect(variants[0]?.height).toBe(780);
    expect(() => variantsOf({ themes: ["sepia"], widths: [360], languages: ["en"] })).toThrow(
      /unknown theme setting sepia/,
    );
  });

  it("maps each theme setting to the browser and the preferences", () => {
    expect(themeSpec("paper")).toEqual({
      colorScheme: "light",
      forcedColors: "none",
      mode: "light",
      light: "paper",
      dark: "dark",
    });
    expect(themeSpec("graphite")).toMatchObject({
      colorScheme: "dark",
      mode: "dark",
      dark: "graphite",
    });
    expect(themeSpec("contrast")).toMatchObject({ mode: "contrast", forcedColors: "none" });
    expect(themeSpec("forced-colors")).toMatchObject({ mode: "light", forcedColors: "active" });
  });

  it("gives the browser the variant's size, language and scheme, without motion", () => {
    const [variant] = variantsOf({ themes: ["night"], widths: [768], languages: ["de"] });
    expect(variant && contextOptions(variant)).toEqual({
      viewport: { width: 768, height: 1024 },
      locale: "de-DE",
      timezoneId: "UTC",
      colorScheme: "dark",
      forcedColors: "none",
      reducedMotion: "reduce",
    });
  });

  it("knows whether a page shows the variant's theme", () => {
    const [night] = variantsOf({ themes: ["night"], widths: [1280], languages: ["en"] });
    const [contrast] = variantsOf({ themes: ["contrast"], widths: [1280], languages: ["en"] });
    if (night === undefined || contrast === undefined) throw new Error("no variant");
    const shown = { mode: "dark", light: "light", dark: "night", forced: false };
    expect(showsTheme(night, shown)).toBe(true);
    expect(showsTheme(night, { ...shown, mode: "system" })).toBe(true);
    expect(showsTheme(night, { ...shown, dark: "graphite" })).toBe(false);
    expect(showsTheme(night, { ...shown, forced: true })).toBe(false);
    expect(showsTheme(contrast, { ...shown, mode: "system" })).toBe(false);
  });
});

describe("states", () => {
  it("changes the page's data requests only, never the shell's", () => {
    const at = (path: string) => `http://127.0.0.1:1${path}`;
    expect(isPageData("GET", at("/api/orgs/o1/dashboards?limit=50"))).toBe(true);
    expect(isPageData("POST", at("/api/orgs/o1/dashboards"))).toBe(false);
    for (const shell of [
      "/api/me",
      "/api/me/preferences",
      "/api/auth/providers",
      "/api/branding",
      "/api/setup",
      "/api/orgs/o1/appearance",
    ]) {
      expect(isPageData("GET", at(shell)), shell).toBe(false);
    }
    expect(isPageData("GET", at("/assets/index.js"))).toBe(false);
  });

  it("empties every list of an answer and keeps the rest", () => {
    expect(emptied({ items: [1, 2], nextCursor: "c", total: 2, title: "x" })).toEqual({
      items: [],
      nextCursor: null,
      total: 0,
      title: "x",
    });
    expect(emptied([1, 2])).toEqual([]);
    expect(emptied("text")).toBe("text");
  });

  it("fails in the server's error shape, with an immediate retry", () => {
    expect(errorAnswer(500)).toEqual({
      status: 500,
      json: { error: { code: "internal", message: "The server failed (sweep state)." } },
      headers: { "retry-after": "0" },
    });
    expect(errorAnswer(403).json).toEqual({
      error: { code: "forbidden", message: "Not allowed (sweep state)." },
    });
  });

  it("names the console lines each failing state causes", () => {
    expect(STATES.filter((state) => stateConsole(state).length > 0)).toEqual([
      "error",
      "forbidden",
      "unreachable",
    ]);
  });
});
