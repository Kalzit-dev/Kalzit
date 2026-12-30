import { onOff, WORDS } from "./options";
import type { ExampleSpec } from "./types";

export const INPUT_BUTTON_TEXT = {
  en: { label: "Access code", show: "Show the code" },
  de: { label: "Zugangscode", show: "Code anzeigen" },
};

export const spec: ExampleSpec = {
  height: 120,
  options: [onOff("disabled", WORDS.disabled)],
  imports: { InputWithButton: ["InputWithButton"] },
  code: (values, locale) => {
    const text = INPUT_BUTTON_TEXT[locale];
    return [
      `<Field label="${text.label}">`,
      `  <InputWithButton type={shown ? "text" : "password"} icon="eye" buttonLabel="${text.show}" pressed={shown} onPress={toggle}${values.disabled === "on" ? " disabled" : ""} />`,
      "</Field>",
    ].join("\n");
  },
};
