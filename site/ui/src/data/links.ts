/** The few addresses outside the site: links only, nothing is loaded from them. */
export const LINKS = {
  repository: "https://github.com/Kalzit-dev/Kalzit",
  /** A file or folder of the repository on main. */
  source: (path: string) => `https://github.com/Kalzit-dev/Kalzit/blob/main/${path}`,
  tree: (path: string) => `https://github.com/Kalzit-dev/Kalzit/tree/main/${path}`,
  /** A file as it stands at a ref (a release tag such as `v0.8.7`). */
  sourceAt: (ref: string, path: string) =>
    `https://github.com/Kalzit-dev/Kalzit/blob/${ref}/${path}`,
  website: "https://kalzit.dev/",
  legalNotice: { en: "https://kalzit.dev/legal-notice/", de: "https://kalzit.dev/de/impressum/" },
  privacy: { en: "https://kalzit.dev/privacy/", de: "https://kalzit.dev/de/datenschutz/" },
} as const;

/**
 * The licence texts of the faces the site ships (SIL Open Font License 1.1), copied at build time
 * from ui/src/assets/fonts to /licenses/fonts/ (astro.config.mjs), next to the fonts themselves.
 */
export const FONT_LICENSES = [
  { name: "Instrument Sans", file: "OFL-instrument-sans.txt" },
  { name: "JetBrains Mono", file: "OFL-jetbrains-mono.txt" },
  { name: "Newsreader", file: "OFL-newsreader.txt" },
].map((font) => ({ ...font, href: `/licenses/fonts/${font.file}` }));
