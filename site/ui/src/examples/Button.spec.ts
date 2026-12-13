import { attrs, ICON, STATE } from "./options";
import type { ExampleSpec } from "./types";

/** The word of each variant (board UiSite, frame 4), also used by the variants example. */
export const BUTTON_WORDS: Record<string, { en: string; de: string }> = {
  primary: { en: "Save", de: "Speichern" },
  secondary: { en: "Cancel", de: "Abbrechen" },
  ghost: { en: "Edit", de: "Bearbeiten" },
  danger: { en: "Delete", de: "Löschen" },
  "ghost-danger": { en: "Revoke", de: "Widerrufen" },
  link: { en: "Why?", de: "Warum?" },
  bar: { en: "Last 24 hours", de: "Letzte 24 Stunden" },
};

/** The icon each variant shows when the option asks for one. */
export const BUTTON_ICONS: Record<string, string> = {
  primary: "save",
  secondary: "close",
  ghost: "edit",
  danger: "trash",
  "ghost-danger": "undo",
  link: "help",
  bar: "calendar",
};

export const spec: ExampleSpec = {
  height: 120,
  options: [
    {
      id: "variant",
      label: { en: "Variant", de: "Variante" },
      values: Object.keys(BUTTON_WORDS).map((value) => ({ value })),
      default: "primary",
    },
    {
      id: "size",
      label: { en: "Size", de: "Größe" },
      values: [{ value: "medium" }, { value: "small" }],
      default: "medium",
    },
    STATE,
    ICON,
  ],
  imports: { Button: ["Button"] },
  code: (values, locale) => {
    const variant = values.variant ?? "primary";
    const icon = BUTTON_ICONS[variant];
    const word = BUTTON_WORDS[variant]?.[locale] ?? "";
    return `<Button${attrs({
      variant: variant === "secondary" ? null : variant,
      size: values.size === "small" ? "small" : null,
      icon: values.icon === "start" ? icon : null,
      iconEnd: values.icon === "end" ? icon : null,
      loading: values.state === "loading",
      disabled: values.state === "disabled",
    })}>${word}</Button>`;
  },
};
