import { attrs, oneOf, stateOf, WORDS } from "./options";
import type { ExampleSpec } from "./types";

export const FILE_BUTTON_TEXT = {
  en: { choose: "Choose a file", none: "No file chosen yet" },
  de: { choose: "Datei wählen", none: "Noch keine Datei gewählt" },
};

export const spec: ExampleSpec = {
  height: 100,
  options: [
    oneOf("size", WORDS.size, "medium", "small"),
    stateOf("default", "loading", "disabled"),
  ],
  imports: { FileButton: ["FileButton"] },
  code: (values, locale) =>
    `<FileButton${attrs({
      accept: ".json",
      icon: "upload",
      size: values.size === "small" ? "small" : null,
      loading: values.state === "loading",
      disabled: values.state === "disabled",
    })} onFile={read}>${FILE_BUTTON_TEXT[locale].choose}</FileButton>`,
};
