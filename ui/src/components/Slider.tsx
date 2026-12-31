import type { InputHTMLAttributes, Ref } from "react";
import { useI18n } from "../i18n/i18n";
import { controlId, describedBy, useFieldControl } from "./Field";
import "./slider.css";

export interface SliderProps
  extends Omit<
    InputHTMLAttributes<HTMLInputElement>,
    "type" | "id" | "className" | "value" | "min" | "max" | "step" | "onChange" | "aria-valuetext"
  > {
  /** The number the handle stands on. */
  value: number;
  /** Where the track begins. */
  min: number;
  /** Where the track ends. */
  max: number;
  /** How far the handle moves at once; 1 when left out. */
  step?: number;
  /** Called with the new number while the handle moves. */
  onChange: (value: number) => void;
  /**
   * The value in words where the number alone says nothing (a date): shown and read out. Without
   * it the number, as the language writes it.
   */
  valueText?: string | undefined;
  /** For a label outside a `Field`; inside one the control takes the field's id. */
  id?: string | undefined;
  /** Further classes for the place it sits in (layout only). */
  className?: string | undefined;
  ref?: Ref<HTMLInputElement> | undefined;
}

/**
 * A number from a small range, chosen by moving along it, with the value beside it: the system's
 * slider in the kit's neutral color. For a value that is judged by what it does (a size, a point
 * in time); a number someone knows is typed: an `Input` of the type number, or a `NumberStepper`.
 */
export function Slider({
  value,
  min,
  max,
  step = 1,
  onChange,
  valueText,
  id,
  className,
  ref,
  "aria-describedby": ownDescription,
  ...rest
}: SliderProps) {
  const { language } = useI18n();
  const field = useFieldControl();
  const own = controlId(field, id);
  const shown = valueText ?? new Intl.NumberFormat(language).format(value);
  return (
    <div className={className === undefined ? "slider" : `slider ${className}`}>
      <input
        ref={ref}
        {...field}
        {...rest}
        id={own}
        aria-describedby={describedBy(field, ownDescription)}
        className="slider__input"
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        // Read as it is shown, where the bare number would be read otherwise ("1,500").
        aria-valuetext={shown === String(value) ? undefined : shown}
        onChange={(event) => onChange(Number(event.currentTarget.value))}
      />
      <output className="slider__value" htmlFor={own}>
        {shown}
      </output>
    </div>
  );
}
