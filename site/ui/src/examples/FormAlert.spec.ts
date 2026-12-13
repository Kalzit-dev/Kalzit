import { onOff } from "./options";
import type { ExampleSpec } from "./types";

export const FORM_ALERT_TEXT = {
  en: "The server could not be reached. Your entries are kept; try again.",
  de: "Der Server war nicht erreichbar. Deine Eingaben bleiben erhalten; versuche es noch einmal.",
};

export const spec: ExampleSpec = {
  height: 120,
  align: "stretch",
  options: [onOff("message", { en: "Message", de: "Meldung" }, true)],
  imports: { FormAlert: ["FormAlert"] },
  code: (values, locale) =>
    values.message === "on"
      ? `<FormAlert>${FORM_ALERT_TEXT[locale]}</FormAlert>`
      : "<FormAlert>{null}</FormAlert>",
};
