import { useState } from "react";
import { Hint } from "../../../../ui/src/components/Hint";
import { RangeSlider } from "../../../../ui/src/components/RangeSlider";
import { RANGE_TEXT } from "./RangeSlider.spec";
import type { ExampleProps } from "./types";

/** The page RangeSlider: a part of the durations of a trace search. */
export default function RangeSliderExample({ locale, values }: ExampleProps) {
  const text = RANGE_TEXT[locale];
  const [low, setLow] = useState(120);
  const [high, setHigh] = useState(340);
  return (
    <div className="s-stack">
      <RangeSlider
        min={0}
        max={500}
        step={10}
        low={{ value: low, label: text.low, valueText: `${low} ms` }}
        high={{ value: high, label: text.high, valueText: `${high} ms` }}
        disabled={values.disabled === "on"}
        onLow={setLow}
        onHigh={setHigh}
      />
      <Hint>{text.between(low, high)}</Hint>
    </div>
  );
}
