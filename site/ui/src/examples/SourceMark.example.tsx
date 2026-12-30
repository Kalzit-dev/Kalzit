import { SourceMark } from "../../../../ui/src/components/SourceMark";
import { SOURCE_TEXT, SOURCE_TYPES } from "./SourceMark.spec";
import type { ExampleProps } from "./types";

/** The page SourceMark: built-in types with their logos, and a plugin's type with letters. */
export default function SourceMarkExample({ locale, values }: ExampleProps) {
  return SOURCE_TYPES.map((type) => (
    <SourceMark
      key={type}
      type={type}
      size={values.size === "small" ? "small" : "medium"}
      label={type === "weather" ? SOURCE_TEXT[locale].plugin : type}
    />
  ));
}
