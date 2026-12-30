import type { Locale } from "../i18n/routes";
import { defaults, type ExampleOption, type ExampleSpec } from "./types";

/** One value of an option, shown on its own: its name and the values that make it. */
export interface ExampleCase {
  name: string;
  values: Readonly<Record<string, string>>;
}

/** The cases of an option with several values, or all the yes/no options together (`title: null`). */
export interface CaseGroup {
  id: string;
  title: string | null;
  cases: readonly ExampleCase[];
}

/** An option made by onOff(): its other value than the default is the only one worth a picture. */
function isSwitch(option: ExampleOption): boolean {
  return option.values.length === 2 && option.values.every(({ value }) => /^(on|off)$/.test(value));
}

/**
 * "Variants and states" of a component page: every value of every option of its example, each
 * with the other options at their default. It comes from the example's spec, so a new value of an
 * option is shown without another file. An option that opens something over the page, or places
 * what is open, says `cases: false`.
 */
export function casesOf(spec: ExampleSpec, locale: Locale): CaseGroup[] {
  const base = defaults(spec);
  const options = (spec.options ?? []).filter((option) => option.cases !== false);
  const groups: CaseGroup[] = options
    .filter((option) => !isSwitch(option))
    .map((option) => ({
      id: option.id,
      title: option.label[locale],
      cases: option.values.map((entry) => ({
        name: entry.label?.[locale] ?? entry.value,
        values: { ...base, [option.id]: entry.value },
      })),
    }));
  const switches = options.filter(isSwitch).map((option) => {
    const other = option.values.find(({ value }) => value !== option.default);
    const value = other?.value ?? option.default;
    const word = other?.label?.[locale] ?? value;
    return {
      name: value === "on" ? option.label[locale] : `${option.label[locale]}: ${word}`,
      values: { ...base, [option.id]: value },
    };
  });
  if (switches.length > 0) groups.push({ id: "switches", title: null, cases: switches });
  return groups;
}
