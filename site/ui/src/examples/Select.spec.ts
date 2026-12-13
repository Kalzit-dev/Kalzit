import { onOff } from "./options";
import type { ExampleSpec } from "./types";

export const SELECT_TEXT = {
  en: {
    label: "Time zone",
    zones: [
      "Browser time",
      "UTC",
      "Europe/Berlin",
      "Europe/London",
      "America/New_York",
      "Asia/Tokyo",
    ],
  },
  de: {
    label: "Zeitzone",
    zones: [
      "Zeit des Browsers",
      "UTC",
      "Europe/Berlin",
      "Europe/London",
      "America/New_York",
      "Asia/Tokyo",
    ],
  },
};

/** The list opens inside the frame, under the control; the frame has room for it. */
export const spec: ExampleSpec = {
  height: 340,
  align: "start",
  options: [
    onOff("searchable", { en: "Search field", de: "Suchfeld" }),
    onOff("disabled", { en: "Disabled", de: "Deaktiviert" }),
  ],
  imports: { Field: ["Field"], Select: ["Select"] },
  code: (values, locale) => {
    const text = SELECT_TEXT[locale];
    const flags = `${values.searchable === "on" ? " searchable" : ""}${values.disabled === "on" ? " disabled" : ""}`;
    return [
      `<Field label="${text.label}">`,
      `  <Select value={zone} onChange={setZone}${flags}>`,
      `    <option value="browser">${text.zones[0]}</option>`,
      '    <option value="UTC">UTC</option>',
      "    …",
      "  </Select>",
      "</Field>",
    ].join("\n");
  },
};
