import { Field, Input } from "../../../../ui/src/components/Field";
import { FIELD_TEXT } from "./Field.spec";
import type { ExampleProps } from "./types";

/** The page Field: a label, an input, and the hint and the error that describe it. */
export default function FieldExample({ locale, values }: ExampleProps) {
  const text = FIELD_TEXT[locale];
  return (
    <Field
      label={text.label}
      hint={values.hint === "on" ? text.hint : undefined}
      error={values.error === "on" ? text.error : undefined}
      required={values.required === "on"}
    >
      <Input inputMode="numeric" defaultValue="8080" />
    </Field>
  );
}
