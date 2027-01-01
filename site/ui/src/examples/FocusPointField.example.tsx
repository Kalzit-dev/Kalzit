import { useState } from "react";
import { FocusPointField } from "../../../../ui/src/components/FocusPointField";
import { FOCUS_TEXT } from "./FocusPointField.spec";
import type { ExampleProps } from "./types";

/** A drawn landscape, so the example loads nothing. */
const PICTURE = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360" viewBox="0 0 640 360"><path fill="#c9d3dc" d="M0 0h640v360H0z"/><circle cx="430" cy="110" r="38" fill="#f2ead8"/><path fill="#8b9aa8" d="M0 250 170 120l130 110 110-70 230 130v70H0z"/><path fill="#5d6b78" d="M0 300l220-60 180 50 240-40v110H0z"/></svg>',
)}`;

/** The page FocusPointField: the point of a sign-in picture that stays in view. */
export default function FocusPointFieldExample({ locale, values }: ExampleProps) {
  const text = FOCUS_TEXT[locale];
  const [point, setPoint] = useState({ x: 67, y: 30 });
  return (
    <FocusPointField
      src={PICTURE}
      value={point}
      areaLabel={text.area(point.x, point.y)}
      numbersLabel={text.numbers}
      xLabel={text.x}
      yLabel={text.y}
      disabled={values.disabled === "on"}
      onChange={setPoint}
    />
  );
}
