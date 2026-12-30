import { useState } from "react";
import { ColorInput } from "../../../../ui/src/components/ColorInput";
import { COLOR_TEXT } from "./ColorInput.spec";
import type { ExampleProps } from "./types";

/** The page ColorInput: any color, by the browser's picker or as a hex value. */
export default function ColorInputExample({ locale, values }: ExampleProps) {
  const start = values.value === "none" ? null : "#6aa3d8";
  return <Colored key={String(start)} locale={locale} values={values} start={start} />;
}

function Colored({ locale, values, start }: ExampleProps & { start: string | null }) {
  const text = COLOR_TEXT[locale];
  const [color, setColor] = useState(start);
  return (
    <ColorInput
      value={color}
      onChange={(next) => setColor(next ?? color)}
      pickerLabel={text.picker}
      hexLabel={text.hex}
      labelled={values.labelled === "on"}
      disabled={values.disabled === "on"}
    />
  );
}
