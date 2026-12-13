import { attrs, onOff } from "./options";
import type { ExampleSpec } from "./types";

export const CHECKBOX_TEXT = {
  en: {
    label: "Send a test mail",
    description: "To your own address, before the report is saved.",
  },
  de: {
    label: "Testmail senden",
    description: "An deine eigene Adresse, bevor der Bericht gespeichert wird.",
  },
};

export const spec: ExampleSpec = {
  height: 120,
  options: [
    {
      id: "checked",
      label: { en: "Value", de: "Wert" },
      values: [
        { value: "off", label: { en: "off", de: "aus" } },
        { value: "on", label: { en: "on", de: "an" } },
        { value: "mixed", label: { en: "mixed", de: "gemischt" } },
      ],
      default: "on",
    },
    onOff("description", { en: "Description", de: "Beschreibung" }),
    onOff("disabled", { en: "Disabled", de: "Deaktiviert" }),
  ],
  imports: { Checkbox: ["Checkbox"] },
  code: (values, locale) => {
    const text = CHECKBOX_TEXT[locale];
    return `<Checkbox${attrs({
      label: text.label,
      description: values.description === "on" ? text.description : null,
      indeterminate: values.checked === "mixed",
      disabled: values.disabled === "on",
    })} checked={${values.checked === "on"}} onChange={toggle} />`;
  },
};
