import { useEffect, useState } from "react";
import { Checkbox } from "../../../../ui/src/components/Checkbox";
import { CHECKBOX_TEXT } from "./Checkbox.spec";
import type { ExampleProps } from "./types";

/** The page Checkbox: one box with its label, set by the options and by a click. */
export default function CheckboxExample({ locale, values }: ExampleProps) {
  const text = CHECKBOX_TEXT[locale];
  const [checked, setChecked] = useState(values.checked === "on");
  useEffect(() => setChecked(values.checked === "on"), [values.checked]);
  return (
    <Checkbox
      label={text.label}
      description={values.description === "on" ? text.description : undefined}
      indeterminate={values.checked === "mixed"}
      disabled={values.disabled === "on"}
      checked={checked}
      onChange={() => setChecked(!checked)}
    />
  );
}
