/**
 * The widths every screen is compared at, each in light and dark: a phone, an iPhone in a phone
 * context, a laptop, a large monitor and an ultrawide one, and the laptop once more at twice the
 * device scale; on a tablet a few screens only. The name is the Playwright project and the folder
 * of its baselines.
 */
export interface Width {
  name: string;
  width: number;
  height: number;
  scale: 1 | 2;
  /**
   * In a phone context (touch, mobile viewport), so the `pointer: coarse` styles show (phone
   * audit of 18 Dec 2026, gate item 3).
   */
  phone?: true;
  /** The only screens taken at this width; without it every screen is. */
  only?: readonly string[];
}

export const WIDTHS: readonly Width[] = [
  { name: "360", width: 360, height: 780, scale: 1 },
  { name: "390", width: 390, height: 844, scale: 1, phone: true },
  // A tablet held upright: only what looks different there than on a phone and on a laptop.
  { name: "820", width: 820, height: 1180, scale: 1, phone: true, only: ["saved analyses"] },
  { name: "1280", width: 1280, height: 800, scale: 1 },
  { name: "2560", width: 2560, height: 1440, scale: 1 },
  { name: "3440", width: 3440, height: 1440, scale: 1 },
  { name: "1280@2x", width: 1280, height: 800, scale: 2 },
];

/**
 * The baselines are Linux pictures: fonts are drawn differently on Windows and macOS, so a run
 * elsewhere would differ everywhere. `KALZIT_VISUAL_ANY_SYSTEM=1` runs it anyway, to look at the
 * pictures.
 */
export const COMPARABLE =
  process.platform === "linux" || process.env.KALZIT_VISUAL_ANY_SYSTEM === "1";
export const NOT_COMPARABLE =
  "the baselines are made on Linux; fonts are drawn differently on other systems";

/**
 * How pictures are compared. Per pixel, `threshold` is the color distance (0 to 1, in YIQ) up to
 * which two pixels count as equal, far stricter than Playwright's 0.2; beyond it a single pixel
 * fails (no share of pixels may differ). It lies below the distance of two neighbouring surface
 * tones, so a panel that gets another ground is found, not only its border. Two runs on one Linux
 * machine give identical pictures; the threshold is not raised to get a run green.
 */
export const COMPARISON = { threshold: 0.025, maxDiffPixels: 0 } as const;

/**
 * The second look at a picture that passed (compare.ts). Playwright leaves out pixels it takes
 * for the smoothing of an edge, whatever their color, and so misses a line one pixel wide that
 * changed. This counts every pixel beyond `threshold`; the few allowed are the corner of a glyph
 * or a curve, less than the shortest line of the UI.
 */
export const STRONG = { threshold: 0.1, maxPixels: 10 } as const;

export const THEMES = ["light", "dark"] as const;
export type Theme = (typeof THEMES)[number];

/**
 * The screens also taken at twice the device scale: one or two of each area, enough to see that
 * icons, hairlines and text stay sharp on a HiDPI screen. All screens at 2x would double the size
 * of the baselines for little more (a screen at 2x shows what it shows at 1x, only sharper).
 */
export const HIDPI_SCREENS: readonly string[] = [
  "home",
  "dashboards",
  "dashboard",
  "panel editor",
  "dashboard time picker",
  "share dialog",
  "explore result",
  "explore documents",
  "explore graph",
  "trace waterfall",
  "data sources",
  "data source",
  "alert rules",
  "alert rule",
  "contact points",
  "reports",
  "members",
  "roles",
  "administration",
  "plugins",
  "general settings",
  "account",
  "usage",
  "sign in",
  "local sign in",
  "public dashboard",
  "public snapshot",
  "public link unavailable",
  "page not found",
  "help: getting started",
];

/**
 * The screens also taken in German (final UI run, FR-97): the tab rows, whose German labels are
 * longer, at a phone width and a laptop width only (visual.config.ts leaves them out elsewhere).
 */
export const GERMAN_SCREENS: readonly string[] = [
  "plugin page",
  "sign-in settings",
  "trace span events",
];
export const GERMAN_WIDTHS: readonly string[] = ["390", "1280"];
export const germanName = (name: string) => `${name} in German`;

/** Screens taken at some widths only, those where they look like no other picture. */
const ONLY_AT: Readonly<Record<string, readonly string[]>> = {
  // The cards use the whole width of an ultrawide monitor, where the list keeps its own.
  "dashboards as cards": ["3440"],
  // Beside the options on a laptop, and as a sheet over the whole screen of a phone.
  "chart picker": ["390", "1280"],
};

/**
 * Whether a width project takes a screen: its own few on a tablet, the German ones at
 * GERMAN_WIDTHS, those of ONLY_AT at theirs, and every other screen.
 */
export function takesScreen(width: Width, name: string): boolean {
  if (width.only !== undefined) {
    return width.only.includes(name);
  }
  return (
    (!name.endsWith(" in German") || GERMAN_WIDTHS.includes(width.name)) &&
    (ONLY_AT[name]?.includes(width.name) ?? true)
  );
}

/** A screen's name inside a regular expression. */
const escaped = (name: string) => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The tests a width project leaves out: German screens and those of ONLY_AT, away from theirs. */
export function screensNotAt(width: Width): RegExp | undefined {
  const names = Object.keys(ONLY_AT).filter((name) => !takesScreen(width, name));
  const left = [
    ...(GERMAN_WIDTHS.includes(width.name) ? [] : [" in German$"]),
    ...names.map((name) => `signed in ${escaped(name)}$`),
  ];
  return left.length === 0 ? undefined : new RegExp(left.join("|"));
}

/** Whether a width project takes the setup steps: not where it takes only a few screens. */
export const takesSetup = (width: Width): boolean => width.only === undefined;

/** The tests of a width project: at twice the scale and on a tablet only their own screens. */
export function screensAt(width: Width): RegExp {
  const only = width.only ?? (width.scale === 1 ? undefined : HIDPI_SCREENS);
  if (only === undefined) {
    return /.*/;
  }
  const names = only.map(escaped);
  const setup = takesSetup(width) ? "|the setup steps$" : "";
  return new RegExp(`signed (in|out) (${names.join("|")})$|every (screen|baseline)${setup}`);
}

/**
 * The setup steps setup.visual.ts takes. The last one exists only once, after the setup is made,
 * so it has no picture at twice the device scale (that page cannot be made a second time).
 */
export const SETUP_STEPS = ["setup 1 code", "setup 2 account", "setup 3 organization"] as const;
export const SETUP_DONE = "setup 4 done";

/** A screen's name as a file name: `explore result` becomes `explore-result`. */
export const slug = (name: string) =>
  name
    .replace(/[^a-z0-9]+/gi, "-")
    .replace(/^-|-$/g, "")
    .toLowerCase();

/**
 * The baseline of a screen in a theme at a width: `<width>/<screen>--<theme>.png`. The theme is
 * light or dark, or one of the further themes of the kit gallery (kitGallery.ts).
 */
export const shotName = (width: Width, screen: string, theme: string): string[] => [
  width.name,
  `${slug(screen)}--${theme}.png`,
];
