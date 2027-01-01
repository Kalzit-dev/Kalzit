import { useState } from "react";
import { Field } from "../../../../ui/src/components/Field";
import { NumberInput, NumberStepper } from "../../../../ui/src/components/NumberStepper";
import { STEPPER_TEXT } from "./NumberStepper.spec";
import type { ExampleProps } from "./types";

/** The page NumberStepper: the height of a panel, typed or moved by one. */
export default function NumberStepperExample({ locale, values }: ExampleProps) {
  const text = STEPPER_TEXT[locale];
  const [rows, setRows] = useState(4);
  const shared = {
    value: rows,
    onChange: setRows,
    min: 2,
    max: 12,
    disabled: values.disabled === "on",
  };
  return (
    <Field label={text.label}>
      {values.kind === "input" ? (
        <NumberInput {...shared} />
      ) : (
        <NumberStepper {...shared} lessLabel={text.less} moreLabel={text.more} />
      )}
    </Field>
  );
}
