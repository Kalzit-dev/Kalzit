import type { ExampleSpec } from "./types";

export const BACK_TEXT = {
  en: { back: "Back to members" },
  de: { back: "Zurück zu den Mitgliedern" },
};

export const spec: ExampleSpec = {
  height: 80,
  imports: { BackLink: ["BackLink"] },
  code: (_values, locale) =>
    `<BackLink link={{ to: "/admin/members" }}>${BACK_TEXT[locale].back}</BackLink>`,
};
