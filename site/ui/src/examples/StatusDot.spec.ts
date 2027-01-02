import { attrs, oneOf, WORDS } from "./options";
import type { ExampleSpec } from "./types";

export const TONES = ["danger", "warning", "success", "muted", "none"] as const;

export const DOT_TEXT = {
  en: { danger: "Firing", warning: "Pending", success: "OK", muted: "No data", none: "Paused" },
  de: {
    danger: "Feuert",
    warning: "Ausstehend",
    success: "In Ordnung",
    muted: "Keine Daten",
    none: "Pausiert",
  },
};

export const toneOf = (value: string | undefined) =>
  TONES.find((tone) => tone === value) ?? "danger";

export const spec: ExampleSpec = {
  height: 100,
  options: [oneOf("tone", WORDS.tone, ...TONES)],
  imports: { StatusDot: ["StatusDot"] },
  code: (values, locale) => {
    const tone = toneOf(values.tone);
    return `<StatusDot${attrs({ tone })} /> ${DOT_TEXT[locale][tone]}`;
  },
};
