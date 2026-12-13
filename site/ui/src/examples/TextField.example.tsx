import { useState } from "react";
import { TextField } from "../../../../ui/src/components/TextField";
import { TEXT_FIELD_TEXT } from "./TextField.spec";
import type { ExampleProps } from "./types";

/** The page TextField: a labelled input with its hint and error, its value kept by the page. */
export default function TextFieldExample({ locale, values }: ExampleProps) {
  const text = TEXT_FIELD_TEXT[locale];
  const [title, setTitle] = useState(text.value);
  return (
    <TextField
      label={text.label}
      value={title}
      onValueChange={setTitle}
      hint={values.hint === "on" ? text.hint : undefined}
      error={values.error === "on" ? text.error : undefined}
      mono={values.mono === "on"}
    />
  );
}
