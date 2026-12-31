import type { ExampleSpec } from "./types";

export const SKIP_TEXT = {
  en: {
    skip: "Skip to content",
    before: "A link of the navigation",
    main: "Click into this frame and press Tab: the skip link comes into sight. Enter moves the focus here.",
  },
  de: {
    skip: "Zum Inhalt springen",
    before: "Ein Link der Navigation",
    main: "Klicke in diesen Rahmen und drücke Tab: Der Sprunglink erscheint. Mit Eingabe geht der Fokus hierher.",
  },
};

export const spec: ExampleSpec = {
  height: 180,
  align: "start",
  imports: { SkipLink: ["SkipLink"] },
  code: (_values, locale) =>
    [
      `<SkipLink target={main}>${SKIP_TEXT[locale].skip}</SkipLink>`,
      "<Sidebar />",
      "<main ref={main} tabIndex={-1}>…</main>",
    ].join("\n"),
};
