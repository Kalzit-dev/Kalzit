import { useState } from "react";
import { ValueButton } from "../../../../ui/src/components/ValueButton";
import type { ExampleProps } from "./types";
import { VALUE_BUTTON_TEXT } from "./ValueButton.spec";

/** The page ValueButton: a name that opens something, or a value that sets a variable. */
export default function ValueButtonExample({ locale, values }: ExampleProps) {
  const text = VALUE_BUTTON_TEXT[locale];
  const [chosen, setChosen] = useState(true);
  const value = values.look === "value";
  return (
    <ValueButton
      look={value ? "value" : "name"}
      strong={values.strong === "on"}
      mono={values.mono === "on"}
      pressed={values.pressed === "on" ? chosen : undefined}
      target="line"
      onClick={() => setChosen(!chosen)}
    >
      {value ? text.value : text.name}
    </ValueButton>
  );
}
