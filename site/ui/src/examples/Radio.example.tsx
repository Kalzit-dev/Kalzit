import { useState } from "react";
import { Radio, RadioGroup } from "../../../../ui/src/components/Radio";
import { RADIO_TEXT } from "./Radio.spec";
import type { ExampleProps } from "./types";

/** The page Radio: the format of an export, each with a line about it. */
export default function RadioExample({ locale, values }: ExampleProps) {
  const text = RADIO_TEXT[locale];
  const [format, setFormat] = useState<"csv" | "png">("csv");
  const row = values.layout === "row";
  return (
    <RadioGroup
      label={text.label}
      layout={row ? "row" : "stack"}
      hint={values.hint === "on" ? text.hint : undefined}
      error={values.error === "on" ? text.error : undefined}
      value={values.error === "on" ? null : format}
      onChange={setFormat}
    >
      <Radio
        value="csv"
        label={text.csv}
        description={row ? undefined : text.csvText}
        detail={row ? undefined : text.csvDetail}
      />
      <Radio value="png" label={text.png} description={row ? undefined : text.pngText} />
    </RadioGroup>
  );
}
