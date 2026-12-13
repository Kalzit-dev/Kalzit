import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { BrowserContext, BrowserContextOptions, Page } from "@playwright/test";

/**
 * The crawler's variants (docs/quality/sweep-088/plan.md, 2.1 "Variants"): every theme setting
 * (the seven themes and forced colors), five widths and both languages. A variant is applied to
 * a browser context through its options and route handlers only: the shared accounts' stored
 * preferences are never changed, so variants run side by side.
 */

const THEME_FILE = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "src",
  "theme",
  "theme.ts",
);

function constList(text: string, name: string): string[] {
  const body = new RegExp(`export const ${name} = \\[([^\\]]*)\\] as const;`).exec(text)?.[1];
  if (body === undefined) {
    throw new Error(`${name} not found in src/theme/theme.ts; update e2e/sweep/variants.ts`);
  }
  return [...body.matchAll(/"([\w-]+)"/g)].map((match) => match[1] ?? "");
}

/** The light and dark variants of src/theme/theme.ts, read from its source. */
export function themeVariants(text = readFileSync(THEME_FILE, "utf8")): {
  light: string[];
  dark: string[];
} {
  return { light: constList(text, "LIGHT_VARIANTS"), dark: constList(text, "DARK_VARIANTS") };
}

/** High contrast is a mode of its own; forced colors is the browser's (Windows high contrast). */
export const CONTRAST = "contrast";
export const FORCED_COLORS = "forced-colors";

/** Every theme setting the crawl knows: the light variants, the dark ones, contrast, forced colors. */
export function themeSettings(): string[] {
  const { light, dark } = themeVariants();
  return [...light, ...dark, CONTRAST, FORCED_COLORS];
}

/** The widths with their heights, from a phone to an ultrawide screen. */
export const SIZES = [
  { width: 360, height: 780 },
  { width: 768, height: 1024 },
  { width: 1280, height: 800 },
  { width: 2560, height: 1440 },
  { width: 3440, height: 1440 },
] as const;

export type Width = (typeof SIZES)[number]["width"];
export const WIDTHS: readonly Width[] = SIZES.map((size) => size.width);

export const LANGUAGES = ["en", "de"] as const;
export type Language = (typeof LANGUAGES)[number];

export interface Variant {
  theme: string;
  language: Language;
  width: Width;
  height: number;
}

/** The stable name of a variant in findings and file names: `dark-de-360`. */
export const variantKey = (variant: Pick<Variant, "theme" | "language" | "width">) =>
  `${variant.theme}-${variant.language}-${variant.width}`;

/** Every combination of the given axes, in a fixed order. */
export function variantsOf(axes: {
  themes: readonly string[];
  widths: readonly Width[];
  languages: readonly Language[];
}): Variant[] {
  const known = new Set(themeSettings());
  return axes.themes.flatMap((theme) => {
    if (!known.has(theme)) {
      throw new Error(`unknown theme setting ${theme}; known: ${[...known].join(", ")}`);
    }
    return axes.languages.flatMap((language) =>
      axes.widths.map((width) => {
        const size = SIZES.find((one) => one.width === width);
        if (size === undefined) {
          throw new Error(`unknown width ${width}`);
        }
        return { theme, language, width, height: size.height };
      }),
    );
  });
}

/** What a theme setting means for the browser and for the account's preferences. */
export interface ThemeSpec {
  colorScheme: "light" | "dark";
  forcedColors: "active" | "none";
  /** The mode (`theme` of the preferences, `data-theme` on the page). */
  mode: "light" | "dark" | "contrast";
  /** The variant of each side, as `data-light` and `data-dark` show them. */
  light: string;
  dark: string;
}

export function themeSpec(theme: string, variants = themeVariants()): ThemeSpec {
  const [defaultLight = "light"] = variants.light;
  const [defaultDark = "dark"] = variants.dark;
  if (theme === FORCED_COLORS) {
    return {
      colorScheme: "light",
      forcedColors: "active",
      mode: "light",
      light: defaultLight,
      dark: defaultDark,
    };
  }
  if (theme === CONTRAST) {
    return {
      colorScheme: "light",
      forcedColors: "none",
      mode: "contrast",
      light: defaultLight,
      dark: defaultDark,
    };
  }
  if (variants.light.includes(theme)) {
    return {
      colorScheme: "light",
      forcedColors: "none",
      mode: "light",
      light: theme,
      dark: defaultDark,
    };
  }
  if (variants.dark.includes(theme)) {
    return {
      colorScheme: "dark",
      forcedColors: "none",
      mode: "dark",
      light: defaultLight,
      dark: theme,
    };
  }
  throw new Error(`unknown theme setting ${theme}`);
}

/** The options of a browser context for a variant; `baseURL` and the like come from the caller. */
export function contextOptions(variant: Variant): BrowserContextOptions {
  const spec = themeSpec(variant.theme);
  return {
    viewport: { width: variant.width, height: variant.height },
    locale: variant.language === "de" ? "de-DE" : "en-US",
    timezoneId: "UTC",
    colorScheme: spec.colorScheme,
    forcedColors: spec.forcedColors,
    // Still pages: a transition caught halfway reads as a wrong color or a moved box.
    reducedMotion: "reduce",
  };
}

function rewritten(
  json: unknown,
  change: (body: Record<string, unknown>) => void,
): Record<string, unknown> | unknown {
  if (json !== null && typeof json === "object" && !Array.isArray(json)) {
    const body = { ...(json as Record<string, unknown>) };
    change(body);
    return body;
  }
  return json;
}

/**
 * Applies a variant's theme to a context before its pages open: the signed-in person's
 * preferences (`/api/me/preferences`) and, for visitors, the server's defaults (`/api/branding`)
 * are answered with the variant's mode and variants, and the first paint (public/theme-boot.js)
 * reads the same from storage. Nothing is written to the server.
 */
export async function applyTheme(
  context: BrowserContext,
  variant: Variant,
  who: "signed in" | "visitor",
): Promise<void> {
  const spec = themeSpec(variant.theme);
  await context.addInitScript(
    ([given, visitor]: [ThemeSpec, boolean]) => {
      try {
        // A visitor's own choice of the mode; never for an account, whose sign-in would adopt
        // it into the stored preferences (preferences.ts, adoptionPatch).
        if (visitor) window.localStorage.setItem("kalzit.theme", given.mode);
        window.localStorage.setItem("kalzit.themeLight", given.light);
        window.localStorage.setItem("kalzit.themeDark", given.dark);
        window.localStorage.setItem("kalzit.defaultThemeLight", given.light);
        window.localStorage.setItem("kalzit.defaultThemeDark", given.dark);
      } catch {
        // Storage blocked: the answers below still decide once the app runs.
      }
    },
    [spec, who === "visitor"] as [ThemeSpec, boolean],
  );
  const answer = async (
    url: RegExp,
    change: (body: Record<string, unknown>) => void,
  ): Promise<void> => {
    await context.route(url, async (route) => {
      if (route.request().method() !== "GET") return route.fallback();
      const response = await route.fetch();
      if (!response.ok()) return route.fulfill({ response });
      // The body is new and plain: the server's encoding and length no longer describe it.
      const headers = { ...response.headers() };
      delete headers["content-encoding"];
      delete headers["content-length"];
      return route.fulfill({ response, headers, json: rewritten(await response.json(), change) });
    });
  };
  await answer(/\/api\/me\/preferences(\?|$)/, (body) => {
    body.theme = spec.mode;
    body.themeLight = spec.light;
    body.themeDark = spec.dark;
  });
  await answer(/\/api\/branding(\?|$)/, (body) => {
    body.defaultTheme = spec.mode;
    body.defaultThemeLight = spec.light;
    body.defaultThemeDark = spec.dark;
  });
}

/** What the page shows of the theme: the mode and both variants, as theme.ts sets them. */
export async function shownTheme(
  page: Page,
): Promise<{ mode: string; light: string; dark: string; forced: boolean }> {
  return await page.evaluate(() => ({
    mode: document.documentElement.dataset.theme ?? "",
    light: document.documentElement.dataset.light ?? "",
    dark: document.documentElement.dataset.dark ?? "",
    forced: matchMedia("(forced-colors: active)").matches,
  }));
}

/** Whether the page shows the variant's theme (a crawl result counts only in its variant). */
export function showsTheme(
  variant: Variant,
  shown: { mode: string; light: string; dark: string; forced: boolean },
): boolean {
  const spec = themeSpec(variant.theme);
  // "System" between the chosen variants shows the same as the mode the color scheme picks.
  const mode = shown.mode === "system" && spec.mode !== "contrast" ? spec.mode : shown.mode;
  return (
    mode === spec.mode &&
    shown.forced === (spec.forcedColors === "active") &&
    (spec.mode !== "light" || shown.light === spec.light) &&
    (spec.mode !== "dark" || shown.dark === spec.dark)
  );
}
