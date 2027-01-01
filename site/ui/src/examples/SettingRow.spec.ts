import { oneOf } from "./options";
import type { ExampleSpec } from "./types";

export const SETTING_TEXT = {
  en: {
    title: "Sharing",
    lead: "Changes apply at once.",
    links: "Public links",
    linksHelp: "Anyone with the link sees the dashboard, without an account.",
    days: "Longest time in days",
    off: "off",
    error: "Enter a number from 1 to 365.",
  },
  de: {
    title: "Teilen",
    lead: "Änderungen gelten sofort.",
    links: "Öffentliche Links",
    linksHelp: "Wer den Link hat, sieht das Dashboard, ohne Konto.",
    days: "Längste Dauer in Tagen",
    off: "aus",
    error: "Gib eine Zahl von 1 bis 365 ein.",
  },
};

/** What the second row says about its value. */
export const SETTING_STATES: Readonly<Record<string, string>> = {
  changed: 'state={{ kind: "changed", defaultText: "30", onReset: reset }}',
  inherited: 'state={{ kind: "inherited", value: "30" }}',
  limited: 'state={{ kind: "limited", max: "90" }}',
  saving: 'state={{ kind: "saving" }}',
  overridden: 'state={{ kind: "overridden", source: "KALZIT_SETTING_SHARING_MAX_EXPIRY_DAYS" }}',
};

export const spec: ExampleSpec = {
  height: 260,
  align: "stretch",
  options: [
    oneOf(
      "state",
      { en: "State", de: "Zustand" },
      ["default", "Default", "Normal"],
      ["changed", "Changed", "Geändert"],
      ["inherited", "Inherited", "Geerbt"],
      ["limited", "Limited", "Begrenzt"],
      ["saving", "Saving", "Wird gespeichert"],
      ["overridden", "From the environment", "Aus der Umgebung"],
      ["error", "Refused", "Abgelehnt"],
    ),
  ],
  imports: { SettingRow: ["SettingCard", "SettingRow"] },
  code: (values, locale) => {
    const text = SETTING_TEXT[locale];
    const state =
      values.state === "error"
        ? ` error="${text.error}"`
        : values.state === undefined || SETTING_STATES[values.state] === undefined
          ? ""
          : ` ${SETTING_STATES[values.state]}`;
    return [
      `<SettingCard title="${text.title}" lead="${text.lead}">`,
      `  <SettingRow label="${text.links}" help="${text.linksHelp}">`,
      "    <Switch checked={on} onChange={toggle} />",
      "  </SettingRow>",
      `  <SettingRow label="${text.days}" width="number"${state}>`,
      '    <Input inputMode="numeric" … />',
      "  </SettingRow>",
      "</SettingCard>",
    ].join("\n");
  },
};
