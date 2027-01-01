import type { ExampleSpec } from "./types";

export const KBD_TEXT = {
  en: { before: "Press", after: "to close the panel." },
  de: { before: "Drücke", after: ", um das Panel zu schließen." },
};

export const spec: ExampleSpec = {
  height: 88,
  imports: { Kbd: ["Kbd"] },
  code: (_values, locale) =>
    `${KBD_TEXT[locale].before} <Kbd>Esc</Kbd>${locale === "de" ? "" : " "}${KBD_TEXT[locale].after}`,
};
