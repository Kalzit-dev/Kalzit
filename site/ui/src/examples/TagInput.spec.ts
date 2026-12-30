import { oneOf, onOff } from "./options";
import type { ExampleSpec } from "./types";

export const TAG_INPUT_TEXT = {
  en: {
    label: "Excluded fields",
    hint: "Enter adds a field.",
    placeholder: "Add a field",
    remove: (name: string) => `Remove ${name}`,
    busy: "Saving…",
    empty: "No fields.",
  },
  de: {
    label: "Ausgeschlossene Felder",
    hint: "Eingabe fügt ein Feld hinzu.",
    placeholder: "Feld hinzufügen",
    remove: (name: string) => `${name} entfernen`,
    busy: "Wird gespeichert…",
    empty: "Keine Felder.",
  },
};

export const spec: ExampleSpec = {
  height: 160,
  align: "stretch",
  options: [
    oneOf(
      "state",
      { en: "State", de: "Zustand" },
      ["default", "Default", "Normal"],
      ["busy", "Saving", "Wird gespeichert"],
      ["readOnly", "Read only", "Nur lesen"],
    ),
    onOff("mono", { en: "Mono", de: "Mono" }, true),
  ],
  imports: { TagInput: ["TagInput"] },
  code: (values, locale) => {
    const text = TAG_INPUT_TEXT[locale];
    const extra = [
      values.mono === "on" ? " mono" : "",
      values.state === "busy" ? ` busy="${text.busy}"` : "",
      values.state === "readOnly" ? ` readOnly empty="${text.empty}"` : "",
    ].join("");
    return [
      `<Field label="${text.label}" hint="${text.hint}">`,
      `  <TagInput label="${text.label}" tags={tags} value={typed} onValueChange={setTyped} onAdd={add} onRemove={remove} placeholder="${text.placeholder}"${extra} />`,
      "</Field>",
    ].join("\n");
  },
};
