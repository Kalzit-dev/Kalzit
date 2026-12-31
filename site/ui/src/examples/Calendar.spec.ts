import { oneOf, onOff, WORDS } from "./options";
import type { ExampleSpec } from "./types";

export const CALENDAR_TEXT = {
  en: { label: "Pick a day" },
  de: { label: "Tag wählen" },
};

export const spec: ExampleSpec = {
  height: 360,
  options: [
    oneOf("kind", WORDS.kind, ["day", "one day", "ein Tag"], ["range", "a range", "ein Zeitraum"]),
    onOff("limits", { en: "With limits", de: "Mit Grenzen" }),
  ],
  imports: { Calendar: ["Calendar"] },
  code: (values, locale) =>
    `<Calendar label="${CALENDAR_TEXT[locale].label}" start={${values.kind === "range" ? "from" : "day"}} end={${values.kind === "range" ? "to" : "day"}} today={today}${values.limits === "on" ? " min={first} max={last}" : ""} onPick={pick} />`,
};
