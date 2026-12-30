import { attrs, onOff } from "./options";
import type { ExampleSpec } from "./types";

export const CARD_TEXT = {
  en: {
    title: "Sign-in",
    state: "On",
    text: "People sign in with their address and a password, or with a passkey.",
  },
  de: {
    title: "Anmeldung",
    state: "An",
    text: "Personen melden sich mit Adresse und Passwort an oder mit einem Passkey.",
  },
};

export const spec: ExampleSpec = {
  height: 180,
  align: "stretch",
  options: [onOff("headerEnd", { en: "Header end", de: "Kopfende" }, true)],
  imports: { Card: ["Card"] },
  code: (values, locale) => {
    const text = CARD_TEXT[locale];
    const end =
      values.headerEnd === "on" ? ` headerEnd={<Badge tone="quiet">${text.state}</Badge>}` : "";
    return [
      `<Card${attrs({ title: text.title })}${end} padded>`,
      `  <p>${text.text}</p>`,
      "</Card>",
    ].join("\n");
  },
};
