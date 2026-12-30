import { attrs, onOff } from "./options";
import type { ExampleSpec } from "./types";

export const SAVE_TEXT = {
  en: { fields: ["Time range", "Recipients"] },
  de: { fields: ["Zeitraum", "Empfänger"] },
};

/** Which fields the option “Changes” marks as changed. */
export function changed(value: string | undefined, locale: "en" | "de"): readonly string[] {
  const fields = SAVE_TEXT[locale].fields;
  if (value === "none") return [];
  return value === "one" ? fields.slice(0, 1) : fields;
}

/** The bar in the flow of the example (`inline`); in the app it stays at the window's edge. */
export const spec: ExampleSpec = {
  height: 100,
  align: "stretch",
  options: [
    {
      id: "changes",
      label: { en: "Changes", de: "Änderungen" },
      values: [
        { value: "several", label: { en: "several", de: "mehrere" } },
        { value: "one", label: { en: "one", de: "eine" } },
        { value: "none", label: { en: "none", de: "keine" } },
      ],
      default: "several",
    },
    onOff("saving", { en: "Saving", de: "Speichert" }),
  ],
  imports: { SaveBar: ["SaveBar"] },
  code: (values, locale) =>
    [
      "<SaveBar",
      `  changes={${JSON.stringify(changed(values.changes, locale)).replaceAll(",", ", ")}}`,
      ...(values.changes === "none" ? ["  always"] : []),
      `  onSave={save} onDiscard={reset}${attrs({ saving: values.saving === "on" })}`,
      "/>",
    ].join("\n"),
};
