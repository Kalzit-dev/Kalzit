import { useEffect, useId, useState } from "react";
import { Switch } from "../../../../ui/src/components/Switch";
import { SWITCH_TEXT } from "./Switch.spec";
import type { ExampleProps } from "./types";

/** The page Switch: a setting's row, its words naming the switch next to them. */
export default function SwitchExample({ locale, values }: ExampleProps) {
  const id = useId();
  const [checked, setChecked] = useState(values.checked === "on");
  useEffect(() => setChecked(values.checked === "on"), [values.checked]);
  return (
    <div className="s-row">
      <span id={id}>{SWITCH_TEXT[locale].label}</span>
      <Switch
        aria-labelledby={id}
        checked={checked}
        disabled={values.disabled === "on"}
        onChange={() => setChecked(!checked)}
      />
    </div>
  );
}
