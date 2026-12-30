import type { InputHTMLAttributes, Ref } from "react";
import { controlId, useFieldControl } from "./Field";
import "./slider.css";

export interface SliderProps
  extends Omit<
    InputHTMLAttributes<HTMLInputElement>,
    "type" | "id" | "className" | "value" | "min" | "max" | "step" | "onChange" | "aria-valuetext"
  > {
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (value: number) => void;
  /** The value in words where the number alone says nothing (a date): shown and read out. */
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
  ...rest
}: SliderProps) {
  const field = useFieldControl();
  const own = controlId(field, id);
  return (
    <div className={className === undefined ? "slider" : `slider ${className}`}>
      <input
        ref={ref}
        {...field}
        {...rest}
        id={own}
        className="slider__input"
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        aria-valuetext={valueText}
        onChange={(event) => onChange(Number(event.currentTarget.value))}
      />
      <output className="slider__value" htmlFor={own}>
        {valueText ?? value}
      </output>
    </div>
  );
}
