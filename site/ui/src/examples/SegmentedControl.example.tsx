import { useState } from "react";
import { SegmentedControl } from "../../../../ui/src/components/SegmentedControl";
import { SEGMENTED_TEXT } from "./SegmentedControl.spec";
import type { ExampleProps } from "./types";

/** The page SegmentedControl: three views, one chosen, applied at once. */
export default function SegmentedControlExample({ locale, values }: ExampleProps) {
  const text = SEGMENTED_TEXT[locale];
  const [view, setView] = useState("list");
  return (
    <SegmentedControl
      label={text.label}
      value={view}
      onChange={setView}
      size={values.size === "small" ? "small" : "medium"}
      disabled={values.disabled === "on"}
      options={[
        { value: "list", label: text.list },
        { value: "cards", label: text.cards },
        { value: "graph", label: text.graph },
      ]}
    />
  );
}
