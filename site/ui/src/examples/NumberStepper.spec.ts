import { oneOf, onOff, WORDS } from "./options";
import type { ExampleSpec } from "./types";

export const STEPPER_TEXT = {
  en: { label: "Height in rows", less: "Height: less", more: "Height: more" },
  de: { label: "Höhe in Zeilen", less: "Höhe: weniger", more: "Höhe: mehr" },
};

export const spec: ExampleSpec = {
  height: 120,
  options: [
    oneOf(
      "kind",
      WORDS.kind,
      ["stepper", "with buttons", "mit Buttons"],
      ["input", "only typed", "nur getippt"],
    ),
    onOff("disabled", WORDS.disabled),
  ],
  imports: { NumberStepper: ["NumberStepper", "NumberInput"] },
  code: (values, locale) => {
    const text = STEPPER_TEXT[locale];
    const rest = `value={rows} onChange={setRows} min={2} max={12}${values.disabled === "on" ? " disabled" : ""}`;
    return [
      `<Field label="${text.label}">`,
      values.kind === "input"
        ? `  <NumberInput ${rest} />`
        : `  <NumberStepper lessLabel="${text.less}" moreLabel="${text.more}" ${rest} />`,
      "</Field>",
    ].join("\n");
  },
};
