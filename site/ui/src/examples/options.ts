import type { ExampleOption } from "./types";

/**
 * Options several examples share, with the words of board UiSite, frame 13: State (Default,
 * Hover, Focus, Loading, Disabled) and Icon (none, start, end).
 */
export const STATE: ExampleOption = {
  id: "state",
  label: { en: "State", de: "Zustand" },
  values: [
    { value: "default", label: { en: "Default", de: "Normal" } },
    { value: "hover", label: { en: "Hover", de: "Darüber" } },
    { value: "focus", label: { en: "Focus", de: "Fokus" } },
    { value: "loading", label: { en: "Loading", de: "Lädt" } },
    { value: "disabled", label: { en: "Disabled", de: "Deaktiviert" } },
  ],
  default: "default",
};

/** STATE with only some of its values, for a component that has no “Loading”. */
export function stateOf(...values: readonly string[]): ExampleOption {
  return { ...STATE, values: STATE.values.filter((entry) => values.includes(entry.value)) };
}

export const ICON: ExampleOption = {
  id: "icon",
  label: { en: "Icon", de: "Icon" },
  values: [
    { value: "none", label: { en: "none", de: "keins" } },
    { value: "start", label: { en: "start", de: "vorn" } },
    { value: "end", label: { en: "end", de: "hinten" } },
  ],
  default: "none",
};

/** A yes/no option. */
export function onOff(id: string, label: ExampleOption["label"], on = false): ExampleOption {
  return {
    id,
    label,
    values: [
      { value: "off", label: { en: "off", de: "aus" } },
      { value: "on", label: { en: "on", de: "an" } },
    ],
    default: on ? "on" : "off",
  };
}

/** An option that opens something over the page: not a case of "Variants and states". */
export function overPage(option: ExampleOption): ExampleOption {
  return { ...option, cases: false };
}

/**
 * JSX attributes for the code line: a string as `name="value"`, `true` as a bare name, anything
 * else (`false`, null, undefined) left out.
 */
export function attrs(
  entries: Readonly<Record<string, string | boolean | null | undefined>>,
): string {
  return Object.entries(entries)
    .flatMap(([name, value]) => {
      if (value === true) return [name];
      if (typeof value === "string") return [`${name}="${value}"`];
      return [];
    })
    .map((part) => ` ${part}`)
    .join("");
}
