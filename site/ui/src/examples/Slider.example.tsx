import { useState } from "react";
import { Field } from "../../../../ui/src/components/Field";
import { Slider } from "../../../../ui/src/components/Slider";
import { SLIDER_TEXT } from "./Slider.spec";
import type { ExampleProps } from "./types";

/** The page Slider: the size of a chart's points, or a day whose number alone says little. */
export default function SliderExample({ locale, values }: ExampleProps) {
  const text = SLIDER_TEXT[locale];
  const [size, setSize] = useState(4);
  const words = values.kind === "words";
  return (
    <div className="s-field">
      <Field label={words ? text.days : text.label}>
        <Slider
          min={1}
          max={words ? 30 : 8}
          value={size}
          valueText={words ? text.day(size) : undefined}
          disabled={values.disabled === "on"}
          onChange={setSize}
        />
      </Field>
    </div>
  );
}
