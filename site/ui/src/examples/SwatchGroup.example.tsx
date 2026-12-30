import { useState } from "react";
import { Button } from "../../../../ui/src/components/Button";
import { SwatchGroup } from "../../../../ui/src/components/SwatchGroup";
import { SWATCH_TEXT } from "./SwatchGroup.spec";
import type { ExampleProps } from "./types";

/** The page SwatchGroup: the color of a series, one out of three. */
export default function SwatchGroupExample({ locale, values }: ExampleProps) {
  const text = SWATCH_TEXT[locale];
  const [color, setColor] = useState("1");
  return (
    <SwatchGroup
      label={text.label}
      compact={values.compact === "on"}
      value={color}
      onChange={setColor}
      options={text.names.map((label, index) => ({
        value: String(index + 1),
        label,
        swatch: <span className={`s-chip s-shade-${index + 1}`} />,
      }))}
      action={values.action === "on" ? <Button size="small">{text.own}</Button> : undefined}
    />
  );
}
