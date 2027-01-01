import { useState } from "react";
import { Field } from "../../../../ui/src/components/Field";
import { InputWithButton } from "../../../../ui/src/components/InputWithButton";
import { INPUT_BUTTON_TEXT } from "./InputWithButton.spec";
import type { ExampleProps } from "./types";

/** The page InputWithButton: a hidden value with a button that shows it. */
export default function InputWithButtonExample({ locale, values }: ExampleProps) {
  const text = INPUT_BUTTON_TEXT[locale];
  const [shown, setShown] = useState(false);
  return (
    <div className="s-field">
      <Field label={text.label}>
        <InputWithButton
          type={shown ? "text" : "password"}
          autoComplete="off"
          defaultValue="example"
          icon="eye"
          buttonLabel={text.show}
          pressed={shown}
          disabled={values.disabled === "on"}
          onPress={() => setShown(!shown)}
        />
      </Field>
    </div>
  );
}
