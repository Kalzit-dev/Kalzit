import { useState } from "react";
import { isComposingKey } from "../lib/ime";
import { Input } from "./Field";
import { IconButton } from "./IconButton";
import "./numberStepper.css";

export interface NumberInputProps {
  /** The number that counts now. */
  value: number;
  /** Called with a whole number within the limits, and only when it is another one. */
  onChange: (value: number) => void;
  /** The smallest number it takes. */
  min: number;
  /** The largest number it takes; none when left out. */
  max?: number | undefined;
  /** It cannot be changed now. */
  disabled?: boolean;
  /** For a label outside a `Field`; inside one the control takes the field's id. */
  id?: string | undefined;
  /** Its name where no label is there to see. */
  "aria-label"?: string | undefined;
  /** The id of a hint that is not the field's. */
  "aria-describedby"?: string | undefined;
}

const within = (next: number, min: number, max: number | undefined) =>
  Math.min(Math.max(next, min), max ?? Number.POSITIVE_INFINITY);

/**
 * A short whole number that is typed. Typing changes nothing until Enter or leaving the field, so
 * a number typed digit by digit does not move the page around on the way; a number outside the
 * limits becomes the nearest one, an empty or wrong entry goes back. Enter takes the number and
 * does not send the form around it.
 */
export function NumberInput({
  value,
  onChange,
  min,
  max,
  disabled = false,
  id,
  "aria-label": ariaLabel,
  "aria-describedby": description,
}: NumberInputProps) {
  const [text, setText] = useState(String(value));
  const [known, setKnown] = useState(value);
  if (value !== known) {
    setKnown(value);
    setText(String(value));
  }
  const commit = () => {
    const next = Number(text);
    if (text.trim() === "" || !Number.isInteger(next)) {
      setText(String(value));
      return;
    }
    const allowed = within(next, min, max);
    setText(String(allowed));
    if (allowed !== value) onChange(allowed);
  };
  return (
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
      aria-describedby={description}
      onChange={(event) => setText(event.currentTarget.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === "Enter" && !isComposingKey(event)) {
          event.preventDefault();
          commit();
        }
      }}
    />
  );
}

export interface NumberStepperProps extends NumberInputProps {
  /** What the buttons do, with the field's name: "Height: less". */
  lessLabel: string;
  /** The name of the button that adds one. */
  moreLabel: string;
}

/** A whole number that is typed (`NumberInput`) or moved by one: minus, field, plus. */
export function NumberStepper({ lessLabel, moreLabel, ...field }: NumberStepperProps) {
  const { value, onChange, min, max, disabled = false } = field;
  // At a limit the button does nothing but stays, so the focus on it does too.
  const step = (by: 1 | -1) => {
    const next = within(value + by, min, max);
    if (next !== value) onChange(next);
  };
  return (
    <span className="number-stepper">
      <IconButton
        icon="minus"
        className="number-stepper__button"
        framed
        label={lessLabel}
        disabled={disabled}
        aria-disabled={value <= min || undefined}
        onClick={() => step(-1)}
      />
      <NumberInput {...field} />
      <IconButton
        icon="plus"
        className="number-stepper__button"
        framed
        label={moreLabel}
        disabled={disabled}
        aria-disabled={(max !== undefined && value >= max) || undefined}
        onClick={() => step(1)}
      />
    </span>
  );
}
