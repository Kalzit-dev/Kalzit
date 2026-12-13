/**
 * The site's own texts in English (board UiSite, frame 13). Short sentences, plain words, no
 * superlatives and no figures in running text. Component and prop names stay as in the code.
 */
export const en = {
  meta: {
    htmlLang: "en",
    siteName: "Kalzit UI",
    skipLink: "Skip to content",
    homeTitle: "Kalzit UI: the kit Kalzit is built from",
    homeDescription:
      "Every component of Kalzit’s kit with a live example, code and props, and the rules we follow when we use them.",
  },
  nav: {
    label: "Main",
    gettingStarted: "Getting started",
    foundations: "Foundations",
    components: "Components",
    patterns: "Patterns",
    accessibility: "Accessibility",
    changes: "Changes",
    search: "Search",
    theme: "Theme",
    language: "Language",
    languageName: "Deutsch",
    languageShort: "DE",
    github: "GitHub",
    website: "kalzit.dev",
    menu: "Menu",
    sections: "Sections",
    onThisPage: "On this page",
    previous: "Previous",
    next: "Next",
    external: "(opens another site)",
  },
  theme: {
    lightGroup: "Light",
    darkGroup: "Dark",
    light: "Light",
    paper: "Paper",
    calcite: "Calcite",
    dark: "Dark",
    graphite: "Graphite",
    night: "Night",
    contrast: "High contrast",
    system: "System",
  },
  home: {
    eyebrow: "Kalzit’s kit",
    title: "The parts Kalzit is built from.",
    lead: "Every component with a live example, code and props. And the rules we follow when we use them. The examples are the real components from the repository.",
    browse: "Browse components",
    start: "Getting started",
    cards: {
      actions: { title: "Actions", text: "Button, IconButton and ToolbarMenu." },
      choices: {
        title: "Choices",
        text: "Switch, SegmentedControl and Tag. A chosen value gets a quiet fill, never a colored frame.",
      },
      themes: { title: "Themes", text: "Every example in every theme of Kalzit." },
      tokens: {
        title: "Tokens",
        text: "Colors, spacing, type and motion. The values come straight from tokens.css.",
      },
      keyboard: {
        title: "Keyboard",
        text: "Every component brings its keys. You see the focus only when you use the keyboard.",
      },
      patterns: {
        title: "Patterns",
        text: "Apply at once or save. One Close per dialog. Actions in the page header.",
        link: "See the patterns",
      },
    },
    caption: "The examples in the cards are real components, here in the theme {theme}.",
  },
  internalKit:
    "Internal kit. The components live in Kalzit’s repository under ui/src/components (AGPL-3.0). There is no npm package yet; @kalzit/ui is planned for milestone M9. Until then, this site shows how Kalzit is built. It is not an installation guide.",
  gettingStarted: {
    title: "Getting started",
    description: "What the kit is, where it stands and the rules for every screen.",
    lead: "Kalzit has one kit. There is no third-party component library next to it.",
    statusTitle: "Status",
    status:
      "No package yet. The kit is a folder in Kalzit’s repository. Until M9 there is no npm install, no version promise and no stable interface. Names and props can change with every Kalzit version. Changes lists what changed.",
    audienceTitle: "Who this site is for",
    audience: "For everyone who builds Kalzit. And for everyone who wants to see how it is built.",
    rulesTitle: "Rules for every screen",
    addingTitle: "Adding a component",
    addingLead:
      "The steps from the guide. The last one is new: every exported component needs its page here. When one is missing, the build names it.",
    source: "From the kit’s guide, ui/src/components/README.md.",
  },
  components: {
    title: "Components",
    description: "Every component of Kalzit’s kit, by group.",
    lead: "One page per component file. Parts of a file, such as LinkButton or TableRow, are sections of its page.",
    counts: "{pages} pages for {components} components, counted at build time.",
    noPageYet: "page follows",
  },
  unreleased: "from {version}, not released yet",
  footer: {
    builtFrom: "Built from main",
    noTracking: "No cookies, no tracking",
    legalNotice: "Legal notice",
    privacy: "Privacy",
    fontLicenses: "Font licenses:",
  },
  notFound: {
    title: "This page doesn’t exist.",
    text: "Search for the component or check the overview.",
    overview: "Component overview",
  },
  example: {
    noScript: "The live example needs JavaScript. You can still read the code and props.",
    failed: "The example couldn’t load.",
    reload: "Reload",
  },
} as const;

/** The shape both catalogs share: the same keys, each a string. */
type Strings<T> = { readonly [K in keyof T]: T[K] extends string ? string : Strings<T[K]> };
export type SiteText = Strings<typeof en>;
