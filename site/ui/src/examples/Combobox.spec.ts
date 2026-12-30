import { oneOf, WORDS } from "./options";
import type { ExampleSpec } from "./types";

export const COMBOBOX_TEXT = {
  en: {
    field: "Search the settings",
    list: "Settings",
    none: "Nothing found.",
    status: (count: number) => (count === 1 ? "1 setting found" : `${count} settings found`),
    groups: [
      { heading: "Sharing", names: ["Public links", "Snapshots"] },
      { heading: "Sign-in", names: ["Passkeys", "Session length"] },
    ],
  },
  de: {
    field: "Einstellungen durchsuchen",
    list: "Einstellungen",
    none: "Nichts gefunden.",
    status: (count: number) =>
      count === 1 ? "1 Einstellung gefunden" : `${count} Einstellungen gefunden`,
    groups: [
      { heading: "Teilen", names: ["Öffentliche Links", "Momentaufnahmen"] },
      { heading: "Anmeldung", names: ["Passkeys", "Sitzungsdauer"] },
    ],
  },
};

export const spec: ExampleSpec = {
  height: 320,
  align: "stretch",
  options: [
    oneOf(
      "kind",
      WORDS.kind,
      ["pane", "list under the field", "Liste unter dem Feld"],
      ["popup", "over the page", "über der Seite"],
      ["multiple", "several", "mehrere"],
    ),
  ],
  imports: {
    Combobox: ["Combobox", "ComboboxField", "ComboboxList", "ComboboxPopup"],
    useCombobox: ["useCombobox"],
  },
  code: (values, locale) => {
    const text = COMBOBOX_TEXT[locale];
    const field = `<ComboboxField combobox={box} label="${text.field}" value={typed} onValueChange={setTyped} status={status} />`;
    const list = `<ComboboxList combobox={box} label="${text.list}"${values.kind === "multiple" ? " multiple" : ""} renderOption={(option) => option.name} />`;
    const head = "const box = useCombobox({ groups, onChoose: open, search: typed });";
    return values.kind === "popup"
      ? [
          head,
          "",
          "<Combobox onLeave={clear}>",
          `  ${field}`,
          '  <ComboboxPopup open={typed !== ""}>',
          `    ${list}`,
          "  </ComboboxPopup>",
          "</Combobox>",
        ].join("\n")
      : [head, "", field, list].join("\n");
  },
};
