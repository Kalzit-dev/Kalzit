import { useState } from "react";
import { isComposingKey } from "../lib/ime";
import { Input } from "./Field";
import { IconButton } from "./IconButton";
import "./numberStepper.css";

export interface NumberStepperProps {
  value: number;
  /** Called with a whole number within the limits, and only when it is another one. */
  onChange: (value: number) => void;
  min: number;
  max?: number | undefined;
  /** What the buttons do, with the field's name: "Height: less". */
  lessLabel: string;
  moreLabel: string;
  disabled?: boolean;
  /** For a label outside a `Field`; inside one the control takes the field's id. */
  id?: string | undefined;
  /** Its name where no label is there to see. */
  "aria-label"?: string | undefined;
}

/**
 * A whole number that is typed or moved by one: minus, field, plus. Typing changes nothing until
 * Enter or leaving the field, so a number typed digit by digit does not move the page around on
 * the way; a number outside the limits becomes the nearest one, an empty or wrong entry goes back.
 * Enter takes the number and does not send the form around it.
 */
export function NumberStepper({
  value,
  onChange,
  min,
  max,
  lessLabel,
  moreLabel,
  disabled = false,
  id,
  "aria-label": ariaLabel,
}: NumberStepperProps) {
  const [text, setText] = useState(String(value));
  const [known, setKnown] = useState(value);
  if (value !== known) {
    setKnown(value);
    setText(String(value));
  }
  const within = (next: number) => Math.min(Math.max(next, min), max ?? Number.POSITIVE_INFINITY);
  // At a limit the button does nothing but stays, so the focus on it does too.
  const step = (by: 1 | -1) => {
    const next = within(value + by);
    if (next !== value) onChange(next);
  };
  const commit = () => {
    const next = Number(text);
    if (text.trim() === "" || !Number.isInteger(next)) {
      setText(String(value));
      return;
    }
    const allowed = within(next);
    setText(String(allowed));
    if (allowed !== value) onChange(allowed);
  };
  return (
    <span className="number-stepper">
      <IconButton
        icon="minus"
        framed
        label={lessLabel}
        disabled={disabled}
        aria-disabled={value <= min || undefined}
        onClick={() => step(-1)}
      />
      <Input
        id={id}
        className="number-stepper__input"
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        step={1}
        value={text}
        disabled={disabled}
        aria-label={ariaLabel}
        onChange={(event) => setText(event.currentTarget.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !isComposingKey(event)) {
            event.preventDefault();
            commit();
          }
        }}
      />
      <IconButton
        icon="plus"
        framed
        label={moreLabel}
        disabled={disabled}
        aria-disabled={(max !== undefined && value >= max) || undefined}
        onClick={() => step(1)}
      />
    </span>
  );
}
