import { useId, useState } from "react";
import { Switch } from "../../../../ui/src/components/Switch";
import { showToast } from "../../../../ui/src/lib/toasts";
import { PATTERN_INSTANT_TEXT } from "./PatternInstant.spec";
import type { ExampleProps } from "./types";

/** Pattern Forms, “Apply at once, with Undo”: a switch, then a toast with Undo, no Save. */
export default function PatternInstant({ locale }: ExampleProps) {
  const text = PATTERN_INSTANT_TEXT[locale];
  const id = useId();
  const [checked, setChecked] = useState(false);
  function change() {
    const next = !checked;
    setChecked(next);
    showToast({ message: next ? text.on : text.off, undo: () => setChecked(!next) });
  }
  return (
    <div className="s-row">
      <span id={id}>{text.label}</span>
      <Switch aria-labelledby={id} checked={checked} onChange={change} />
    </div>
  );
}
