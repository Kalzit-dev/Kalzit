import { attrs, oneOf, onOff, WORDS } from "./options";
import type { ExampleSpec } from "./types";

export const FILE_DROP_TEXT = {
  en: {
    label: "Drop a file here or choose one",
    hint: "JSON, at most 10 MB",
    another: "Drop or choose another one",
    size: "24 KB",
    error: "The file is larger than 10 MB.",
  },
  de: {
    label: "Lege eine Datei hier ab oder wähle eine",
    hint: "JSON, höchstens 10 MB",
    another: "Lege eine andere ab oder wähle eine",
    size: "24 KB",
    error: "Die Datei ist größer als 10 MB.",
  },
};

export const spec: ExampleSpec = {
  height: 230,
  align: "stretch",
  options: [
    oneOf(
      "state",
      { en: "State", de: "Zustand" },
      ["empty", "Empty", "Leer"],
      ["file", "With a file", "Mit einer Datei"],
      ["error", "Refused", "Abgelehnt"],
      ["busy", "On its way", "Unterwegs"],
      ["disabled", "Disabled", "Deaktiviert"],
    ),
    oneOf("size", WORDS.size, "medium", "large"),
    onOff("tile", { en: "Tile", de: "Kachel" }),
  ],
  imports: { FileDrop: ["FileDrop"] },
  code: (values, locale) => {
    const text = FILE_DROP_TEXT[locale];
    const file = values.state === "file";
    return `<FileDrop${attrs({
      accept: ".json",
      label: text.label,
      hint: file ? text.another : text.hint,
      error: values.state === "error" ? text.error : null,
      size: values.size === "large" ? "large" : null,
      tile: values.tile === "on",
      busy: values.state === "busy",
      disabled: values.state === "disabled",
    })}${file ? " file={{ name: file.name, detail: size }}" : ""} onFile={check} />`;
  },
};
