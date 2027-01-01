import type { ExampleSpec } from "./types";

export const DIALOG_TRIGGER_TEXT = {
  en: { open: "Search", title: "Search", body: "The dialog the button opens." },
  de: { open: "Suchen", title: "Suche", body: "Der Dialog, den der Button öffnet." },
};

export const spec: ExampleSpec = {
  height: 220,
  imports: { DialogTrigger: ["DialogTrigger"] },
  code: (_values, locale) =>
    [
      '<DialogTrigger className="top-bar__search" onOpen={() => setOpen(true)}>',
      '  <Icon name="search" />',
      `  ${DIALOG_TRIGGER_TEXT[locale].open}`,
      "</DialogTrigger>",
    ].join("\n"),
};
