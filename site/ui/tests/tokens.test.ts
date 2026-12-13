import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  contrastOf,
  groupOf,
  isPlainColor,
  parseDeclarations,
  pixels,
  resolveValue,
  THEMES,
  TOKENS_FILE,
  token,
  tokens,
} from "../src/data/tokens";

const SAMPLE = `
/* A file comment. */
@layer tokens {
  :root {
    /* The page. */
    --bg: light-dark(var(--light-bg), var(--dark-bg));
    --text: light-dark(oklch(20% 0 0), oklch(96% 0 0));
    --gap: var(--space-2, 0.5rem);
    --space-2: 0.5rem;
    /* Fast,
       on purpose. */
    --duration-fast: 120ms;
    --z-menu: 100;
  }
  :root[data-theme="contrast"] {
    --text: light-dark(oklch(0% 0 0), oklch(100% 0 0));
  }
  @media (prefers-reduced-motion: reduce) {
    :root {
      --duration-fast: 0ms;
    }
  }
}
@layer tokens {
  :root,
  [data-light="light"] {
    --light-bg: oklch(97% 0 0);
  }
  :root,
  [data-dark="dark"] {
    --dark-bg: oklch(19% 0 0);
  }
  [data-light="paper"] {
    --light-bg: oklch(96% 0.008 85);
  }
  [data-dark="night"] {
    --dark-bg: oklch(20% 0.025 255);
  }
  :root [data-light],
  :root [data-dark] {
    --bg: light-dark(var(--light-bg), var(--dark-bg));
  }
}
`;

describe("the tokens of the foundations pages", () => {
  it("reads each declaration with its comment and the rules around it", () => {
    const declarations = parseDeclarations(SAMPLE);
    const bg = declarations.find((entry) => entry.name === "--bg");
    expect(bg?.comment).toBe("The page.");
    expect(bg?.context).toEqual(["@layer tokens", ":root"]);
    expect(declarations.find((entry) => entry.name === "--duration-fast")?.comment).toBe(
      "Fast, on purpose.",
    );
    // A comment before the rule does not belong to the first declaration of the next rule.
    expect(declarations.find((entry) => entry.name === "--light-bg")?.comment).toBe("");
  });

  it("works out var() and light-dark() per scheme", () => {
    const map = new Map([
      ["--a", "light-dark(var(--b), oklch(50% 0 0))"],
      ["--b", "oklch(90% 0 0)"],
    ]);
    expect(resolveValue("var(--a)", map, "light")).toBe("oklch(90% 0 0)");
    expect(resolveValue("var(--a)", map, "dark")).toBe("oklch(50% 0 0)");
    expect(resolveValue("var(--missing, 4px)", map, "light")).toBe("4px");
    expect(resolveValue("calc(var(--missing) * 2)", map, "light")).toBe("calc(var(--missing) * 2)");
  });

  it("gives each token its value in every theme, contrast and reduced motion included", () => {
    const list = tokens(SAMPLE);
    expect(list.map((entry) => entry.name)).toEqual([
      "--bg",
      "--text",
      "--gap",
      "--space-2",
      "--duration-fast",
      "--z-menu",
      "--light-bg",
      "--dark-bg",
    ]);
    const bg = token("--bg", list);
    expect(bg.themes.light).toBe("oklch(97% 0 0)");
    expect(bg.themes.paper).toBe("oklch(96% 0.008 85)");
    expect(bg.themes.dark).toBe("oklch(19% 0 0)");
    expect(bg.themes.night).toBe("oklch(20% 0.025 255)");
    expect(token("--text", list).themes.contrast).toBe("oklch(100% 0 0)");
    expect(token("--gap", list).themes.dark).toBe("0.5rem");
    expect(token("--duration-fast", list).reducedMotion).toBe("0ms");
    expect(token("--z-menu", list).reducedMotion).toBeNull();
    expect(() => token("--nothing", list)).toThrow(/no --nothing/);
  });

  it("sorts each token into a group of the filter", () => {
    expect(groupOf("--z-menu", "100")).toBe("layer");
    expect(groupOf("--duration-fast", "120ms")).toBe("duration");
    expect(groupOf("--easing", "cubic-bezier(0.2, 0, 0, 1)")).toBe("duration");
    expect(groupOf("--radius-sm", "4px")).toBe("radius");
    expect(groupOf("--font-size-sm", "0.8125rem")).toBe("type");
    expect(groupOf("--space-4", "1rem")).toBe("space");
    expect(groupOf("--accent", "light-dark(oklch(50% 0.1 52), oklch(79% 0.085 68))")).toBe("color");
    expect(groupOf("--control-height", "2rem")).toBe("size");
    expect(pixels("0.75rem")).toBe(12);
    expect(pixels("7px")).toBe(7);
    expect(pixels("calc(1px)")).toBeNull();
  });

  it("measures only opaque colors: an alpha stops the build instead of a wrong ratio", () => {
    expect(isPlainColor("oklch(50% 0.1 52)")).toBe(true);
    expect(isPlainColor("oklch(50% 0.1 52 / 40%)")).toBe(false);
    expect(isPlainColor("oklch(50% 0.1 52 / 0.4)")).toBe(false);
    expect(isPlainColor("calc(1px)")).toBe(false);
    expect(contrastOf("oklch(0% 0 0)", "oklch(100% 0 0)")).toBe(21);
    expect(() => contrastOf("oklch(0% 0 0 / 50%)", "oklch(100% 0 0)")).toThrow(/opaque/);
    expect(() => contrastOf("oklch(0% 0 0)", "light-dark(red, blue)")).toThrow(/opaque/);
  });

  it("reads the kit's real file: every theme, plain colors and the measured contrast", () => {
    const list = tokens();
    expect(readFileSync(TOKENS_FILE, "utf8")).toContain("--bg:");
    expect(THEMES).toHaveLength(7);
    for (const name of [
      "--bg",
      "--bg-surface",
      "--bg-raised",
      "--text",
      "--text-muted",
      "--accent",
    ]) {
      for (const theme of THEMES) {
        expect(isPlainColor(token(name, list).themes[theme.id]), `${name} in ${theme.id}`).toBe(
          true,
        );
      }
    }
    // Paper and graphite change the ground, not the dark one; contrast takes its own black text.
    const bg = token("--bg", list);
    expect(bg.themes.paper).not.toBe(bg.themes.light);
    expect(bg.themes.graphite).not.toBe(bg.themes.dark);
    // The kit's own promise, measured here the same way: text reaches 4.5:1 on the page.
    for (const theme of THEMES) {
      const text = token("--text", list).themes[theme.id];
      expect(contrastOf(text, bg.themes[theme.id])).toBeGreaterThanOrEqual(4.5);
    }
    // Every name once.
    expect(new Set(list.map((entry) => entry.name)).size).toBe(list.length);
  });
});
