import { attrs, oneOf, onOff, WORDS } from "./options";
import type { ExampleSpec } from "./types";

export const ADD_PLACE_TEXT = {
  en: { add: "Pin a dashboard" },
  de: { add: "Dashboard anheften" },
};

export const spec: ExampleSpec = {
  height: 130,
  align: "stretch",
  options: [oneOf("size", WORDS.size, "row", "area"), onOff("disabled", WORDS.disabled)],
  imports: { AddPlace: ["AddPlace"] },
  code: (values, locale) =>
    `<AddPlace${attrs({
      size: values.size === "area" ? "area" : null,
      disabled: values.disabled === "on",
    })} onClick={pin}>${ADD_PLACE_TEXT[locale].add}</AddPlace>`,
};
