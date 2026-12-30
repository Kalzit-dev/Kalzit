import { readFileSync } from "node:fs";
import { resolve } from "node:path";
// The kit's own measure, the one its style tests check every theme with.
import { contrastRatio } from "../../../../ui/src/test/contrast";
import { UI_SRC } from "./kit";

/**
 * The kit's tokens as the foundations pages show them (board UiSite, frame 7): every custom
 * property of ui/src/styles/tokens.css, read at build time from the same commit, with the comment
 * that stands on it in the file and its value in each theme of Kalzit. No value is typed twice.
 *
 * The file declares a token on `:root` (once for both schemes, with light-dark()), changes the
 * neutral ones per theme variant (`[data-light="paper"]`, `[data-dark="night"]`), overrides some
 * for high contrast (`:root[data-theme="contrast"]`) and sets the durations to zero for reduced
 * motion. A value per theme is the declaration that applies there, with var() and light-dark()
 * worked out.
 */
export const TOKENS_FILE = resolve(UI_SRC, "styles/tokens.css");

/** One declaration of a custom property, with the selectors and at-rules around it. */
export interface Declaration {
  name: string;
  value: string;
  /** The comment right before it, without the comment marks; empty without one. */
  comment: string;
  /** The preludes around it, outermost first: `@layer tokens`, `:root`. */
  context: string[];
}

/** The groups of the tokens page's filter, in its order. */
export const TOKEN_GROUPS = [
  "color",
  "space",
  "size",
  "radius",
  "type",
  "duration",
  "layer",
] as const;
export type TokenGroup = (typeof TOKEN_GROUPS)[number];

/** The themes of Kalzit in the order of its menu: the light variants, the dark ones, contrast. */
export const THEMES = [
  { id: "light", scheme: "light", variant: "light" },
  { id: "paper", scheme: "light", variant: "paper" },
  { id: "calcite", scheme: "light", variant: "calcite" },
  { id: "dark", scheme: "dark", variant: "dark" },
  { id: "graphite", scheme: "dark", variant: "graphite" },
  { id: "night", scheme: "dark", variant: "night" },
  // High contrast follows the system; the site shows it on ink (frame 5), so its dark side.
  { id: "contrast", scheme: "dark", variant: null },
] as const;
export type ThemeId = (typeof THEMES)[number]["id"];

export interface Token {
  name: string;
  group: TokenGroup;
  /** The value as `:root` declares it. */
  value: string;
  comment: string;
  /** The value in each theme, worked out; the same text in every theme when it does not change. */
  themes: Record<ThemeId, string>;
  /** The value with reduced motion, when the file changes it then. */
  reducedMotion: string | null;
}

/** Splits the file into its custom property declarations. Comments inside values are dropped. */
export function parseDeclarations(css: string): Declaration[] {
  const out: Declaration[] = [];
  const context: string[] = [];
  let buffer = "";
  let comment = "";
  let at = 0;
  while (at < css.length) {
    if (css.startsWith("/*", at)) {
      const end = css.indexOf("*/", at + 2);
      const text = css.slice(at + 2, end < 0 ? css.length : end);
      // Only a comment that stands alone before a declaration belongs to it.
      if (buffer.trim() === "") comment = cleanComment(text);
      at = end < 0 ? css.length : end + 2;
      continue;
    }
    const char = css[at];
    if (char === "{") {
      context.push(buffer.trim().replace(/\s+/g, " "));
      buffer = "";
      comment = "";
    } else if (char === "}") {
      record(buffer);
      context.pop();
      buffer = "";
      comment = "";
    } else if (char === ";") {
      record(buffer);
      buffer = "";
      comment = "";
    } else {
      buffer += char;
    }
    at += 1;
  }
  return out;

  function record(text: string) {
    const match = /^\s*(--[\w-]+)\s*:\s*([\s\S]*?)\s*$/.exec(text);
    if (match === null) return;
    out.push({
      name: match[1] ?? "",
      value: (match[2] ?? "").replace(/\s+/g, " ").replace(/\(\s+/g, "(").replace(/\s+\)/g, ")"),
      comment,
      context: [...context],
    });
  }
}

function cleanComment(text: string): string {
  return text
    .split("\n")
    .map((line) => line.replace(/^\s*\*?\s?/, "").trim())
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}

/** The selectors of a rule's prelude, one by one. */
function selectorsOf(prelude: string): string[] {
  return prelude.split(",").map((part) => part.trim());
}

/** Where a declaration applies, as far as the pages need to know. */
function placeOf(
  declaration: Declaration,
):
  | { kind: "root" }
  | { kind: "variant"; side: "light" | "dark"; variant: string }
  | { kind: "contrast" }
  | { kind: "reduced" }
  | { kind: "other" } {
  const preludes = declaration.context.filter((prelude) => !prelude.startsWith("@layer"));
  const media = preludes.filter((prelude) => prelude.startsWith("@media"));
  const rule = preludes.filter((prelude) => !prelude.startsWith("@"));
  if (rule.length !== 1) return { kind: "other" };
  const selectors = selectorsOf(rule[0] ?? "");
  if (media.length === 1 && /prefers-reduced-motion:\s*reduce/.test(media[0] ?? "")) {
    return selectors.includes(":root") ? { kind: "reduced" } : { kind: "other" };
  }
  if (media.length > 0) return { kind: "other" };
  if (selectors.includes(':root[data-theme="contrast"]')) return { kind: "contrast" };
  for (const selector of selectors) {
    const variant = /^\[data-(light|dark)="(\w+)"\]$/.exec(selector);
    if (variant !== null) {
      return { kind: "variant", side: variant[1] as "light" | "dark", variant: variant[2] ?? "" };
    }
  }
  if (selectors.includes(":root")) return { kind: "root" };
  return { kind: "other" };
}

/** The top-level arguments of a function's argument text. */
export function splitArguments(text: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = "";
  for (const char of text) {
    if (char === "(") depth += 1;
    if (char === ")") depth -= 1;
    if (char === "," && depth === 0) {
      parts.push(current.trim());
      current = "";
    } else {
      current += char;
    }
  }
  parts.push(current.trim());
  return parts;
}

/** The text between a function's parentheses, starting at the opening one. */
function argumentsAt(text: string, open: number): { inner: string; end: number } {
  let depth = 0;
  for (let at = open; at < text.length; at += 1) {
    if (text[at] === "(") depth += 1;
    if (text[at] === ")") {
      depth -= 1;
      if (depth === 0) return { inner: text.slice(open + 1, at), end: at + 1 };
    }
  }
  return { inner: text.slice(open + 1), end: text.length };
}

/**
 * A value with every var() replaced by the token's value and every light-dark() by the side of
 * the scheme. A token that is not declared keeps its fallback, or stays as var().
 */
export function resolveValue(
  value: string,
  tokens: ReadonlyMap<string, string>,
  scheme: "light" | "dark",
  depth = 0,
): string {
  if (depth > 20) return value;
  let out = "";
  let at = 0;
  while (at < value.length) {
    const rest = value.slice(at);
    const fn = /^(var|light-dark)\(/.exec(rest);
    if (fn === null) {
      out += value[at];
      at += 1;
      continue;
    }
    const open = at + (fn[1]?.length ?? 0);
    const { inner, end } = argumentsAt(value, open);
    const args = splitArguments(inner);
    if (fn[1] === "light-dark") {
      const side = scheme === "light" ? args[0] : args[1];
      out += resolveValue(side ?? "", tokens, scheme, depth + 1);
    } else {
      const name = args[0] ?? "";
      const own = tokens.get(name);
      if (own !== undefined) out += resolveValue(own, tokens, scheme, depth + 1);
      else if (args.length > 1)
        out += resolveValue(args.slice(1).join(", "), tokens, scheme, depth + 1);
      else out += `var(${name})`;
    }
    at = end;
  }
  return out;
}

/** The group a token belongs to on the tokens page. */
export function groupOf(name: string, value: string): TokenGroup {
  if (name.startsWith("--z-")) return "layer";
  if (/^--(duration|easing)/.test(name)) return "duration";
  if (name.startsWith("--radius")) return "radius";
  if (/^--(font|line-height|letter-spacing)/.test(name)) return "type";
  if (name.startsWith("--space-")) return "space";
  if (/oklch\(|color-mix\(|light-dark\(|#[0-9a-f]{3,8}\b|\btransparent\b/i.test(value))
    return "color";
  return "size";
}

let cache: Token[] | null = null;

/** Every token of the file (or of the given text) in the order of the file, each once. */
export function tokens(css?: string): Token[] {
  if (css === undefined) {
    cache ??= readTokens(readFileSync(TOKENS_FILE, "utf8"));
    return cache;
  }
  return readTokens(css);
}

function readTokens(css: string): Token[] {
  const declarations = parseDeclarations(css);
  const root = new Map<string, Declaration>();
  const variants = new Map<string, Map<string, string>>();
  const contrast = new Map<string, string>();
  const reduced = new Map<string, string>();
  const order: string[] = [];
  for (const declaration of declarations) {
    const place = placeOf(declaration);
    if (place.kind === "root" || place.kind === "variant") {
      if (!order.includes(declaration.name)) order.push(declaration.name);
    }
    if (place.kind === "root") {
      // A later :root declaration wins, as in the cascade; the first comment stays if the later has none.
      const before = root.get(declaration.name);
      root.set(declaration.name, {
        ...declaration,
        comment: declaration.comment || before?.comment || "",
      });
    } else if (place.kind === "variant") {
      const key = `${place.side}:${place.variant}`;
      const map = variants.get(key) ?? new Map<string, string>();
      map.set(declaration.name, declaration.value);
      variants.set(key, map);
      if (!root.has(declaration.name) && (place.variant === "light" || place.variant === "dark")) {
        root.set(declaration.name, declaration);
      }
    } else if (place.kind === "contrast") {
      contrast.set(declaration.name, declaration.value);
    } else if (place.kind === "reduced") {
      reduced.set(declaration.name, declaration.value);
    }
  }

  const base = new Map([...root].map(([name, declaration]) => [name, declaration.value]));
  const perTheme = THEMES.map((theme) => {
    const map = new Map(base);
    if (theme.variant !== null) {
      for (const [name, value] of variants.get(`${theme.scheme}:${theme.variant}`) ?? []) {
        map.set(name, value);
      }
    } else {
      for (const [name, value] of contrast) map.set(name, value);
    }
    return { theme, map };
  });

  return order.map((name): Token => {
    const declaration = root.get(name);
    const value = declaration?.value ?? "";
    const themes = Object.fromEntries(
      perTheme.map(({ theme, map }) => [
        theme.id,
        resolveValue(map.get(name) ?? value, map, theme.scheme),
      ]),
    ) as Record<ThemeId, string>;
    return {
      name,
      group: groupOf(name, `${value} ${themes.light}`),
      value,
      comment: declaration?.comment ?? "",
      themes,
      reducedMotion: reduced.get(name) ?? null,
    };
  });
}

/** WCAG contrast of two plain oklch() colors, rounded to one decimal place. */
export function contrastOf(foreground: string, background: string): number {
  // The measure reads lightness, chroma and hue only: a see-through color would get the ratio of
  // its opaque twin. The build stops instead of printing a wrong number.
  for (const color of [foreground, background]) {
    if (!isPlainColor(color)) {
      throw new Error(`No contrast for ${color}: the measure needs an opaque oklch() color.`);
    }
  }
  return Math.round(contrastRatio(foreground, background) * 10) / 10;
}

/** One token by name; throws when the file has no such token, so a page never shows a gap. */
export function token(name: string, list: readonly Token[] = tokens()): Token {
  const found = list.find((entry) => entry.name === name);
  if (found === undefined) throw new Error(`tokens.css has no ${name}`);
  return found;
}

/**
 * Whether a value worked out to one plain, opaque color the page can draw and measure. An alpha
 * (`oklch(50% 0 0 / 40%)`) does not count: its look depends on what lies below it.
 */
export function isPlainColor(value: string): boolean {
  return /^oklch\([^()/]*\)$/.test(value);
}

/** The anchor of a token on the tokens page. */
export function tokenAnchor(name: string): string {
  return `token${name}`;
}

/** A length in rem or px as px, for the captions; null for anything else. */
export function pixels(value: string): number | null {
  const rem = /^(-?[\d.]+)rem$/.exec(value);
  if (rem !== null) return Number(rem[1]) * 16;
  const px = /^(-?[\d.]+)px$/.exec(value);
  if (px !== null) return Number(px[1]);
  return null;
}
