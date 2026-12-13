/** The few addresses outside the site: links only, nothing is loaded from them. */
export const LINKS = {
  repository: "https://github.com/Kalzit-dev/Kalzit",
  /** A file or folder of the repository on main. */
  source: (path: string) => `https://github.com/Kalzit-dev/Kalzit/blob/main/${path}`,
  tree: (path: string) => `https://github.com/Kalzit-dev/Kalzit/tree/main/${path}`,
  website: "https://kalzit.dev/",
  legalNotice: { en: "https://kalzit.dev/legal-notice/", de: "https://kalzit.dev/de/impressum/" },
  privacy: { en: "https://kalzit.dev/privacy/", de: "https://kalzit.dev/de/datenschutz/" },
} as const;
