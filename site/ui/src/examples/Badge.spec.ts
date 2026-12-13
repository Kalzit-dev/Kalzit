import { attrs } from "./options";
import type { ExampleSpec } from "./types";

export const BADGE_TEXT = {
  en: {
    words: {
      neutral: "This browser",
      quiet: "12",
      outlined: "Paused",
      danger: "Firing",
      warning: "No data",
    },
  },
  de: {
    words: {
      neutral: "Dieser Browser",
      quiet: "12",
      outlined: "Pausiert",
      danger: "Feuert",
      warning: "Keine Daten",
    },
  },
};

export type BadgeKey = keyof (typeof BADGE_TEXT)["en"]["words"];

export const spec: ExampleSpec = {
  height: 88,
  options: [
    {
      id: "tone",
      label: { en: "Tone", de: "Ton" },
      values: [
        { value: "neutral" },
        { value: "quiet" },
        { value: "outlined" },
        { value: "danger" },
        { value: "warning" },
      ],
      default: "neutral",
    },
  ],
  imports: { Badge: ["Badge"] },
  code: (values, locale) => {
    const tone = (values.tone ?? "neutral") as BadgeKey;
    return `<Badge${attrs({ tone: tone === "neutral" ? null : tone })}>${BADGE_TEXT[locale].words[tone]}</Badge>`;
  },
};
