import { attrs, oneOf, onOff, stateOf, WORDS } from "./options";
import type { ExampleSpec } from "./types";

export const SPLIT_TEXT = {
  en: {
    save: "Save",
    more: "More ways to save",
    saveAs: "Save as…",
    saveClose: "Save and close",
    header: "Saved 6 min ago by you",
  },
  de: {
    save: "Speichern",
    more: "Weitere Wege zu speichern",
    saveAs: "Speichern unter…",
    saveClose: "Speichern und schließen",
    header: "Vor 6 min von dir gespeichert",
  },
};

export const spec: ExampleSpec = {
  height: 200,
  align: "start",
  options: [
    oneOf("variant", { en: "Variant", de: "Variante" }, "secondary", "ghost"),
    oneOf("size", WORDS.size, "medium", "small"),
    stateOf("default", "loading", "disabled"),
    onOff("header", { en: "Line above the entries", de: "Zeile über den Einträgen" }),
  ],
  imports: { SplitButton: ["SplitButton"] },
  code: (values, locale) => {
    const text = SPLIT_TEXT[locale];
    return `<SplitButton${attrs({
      variant: values.variant === "ghost" ? "ghost" : null,
      size: values.size === "small" ? "small" : null,
      loading: values.state === "loading",
      disabled: values.state === "disabled",
      menuLabel: text.more,
      header: values.header === "on" ? text.header : null,
    })} entries={entries} onClick={save}>${text.save}</SplitButton>`;
  },
};
