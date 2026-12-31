import { type FieldsetHTMLAttributes, type ReactNode, useId } from "react";
import { Icon } from "./Icon";
import { radioProps } from "./radioProps";
import "./swatchGroup.css";

export interface SwatchOption<Value extends string> {
  value: Value;
  /** The colour's name: read out, and the tooltip. */
  label: string;
  /** What the option looks like: a chip that fills its cell, drawn by the caller. */
  swatch: ReactNode;
  /** A sign on the chip while it is not chosen: the plus of "own colour". */
  icon?: "plus" | undefined;
}

export interface SwatchGroupProps<Value extends string>
  extends Omit<FieldsetHTMLAttributes<HTMLFieldSetElement>, "className" | "onChange" | "children"> {
  /** The group's name, shown above the swatches. */
  label: ReactNode;
  /** The name is only read out, where a row or heading already says it. */
  hideLabel?: boolean;
  /** The chosen option; null while none of them is. */
  value: Value | null;
  /** Called with the value of the colour that was chosen. */
  onChange: (value: Value) => void;
  /** The colours, in the order they stand in. */
  options: readonly SwatchOption<Value>[];
  /** Swatches closer together, for rows such as threshold steps. */
  compact?: boolean;
  /**
   * A kit `Button` after the swatches, for what is no choice by itself: "Own color…", which opens
   * a dialog each time it is pressed. Give it `aria-pressed` while an own colour is chosen, and
   * the group the value null.
   */
  action?: ReactNode;
  /** Under the swatches, still part of the group: the field of an own colour. */
  children?: ReactNode;
}

/**
 * One colour out of a few, shown as swatches: radio buttons, so the group is one tab stop and the
 * arrow keys move and choose. The chosen one carries a check on a neutral backing, never a
 * coloured ring, and each has its name. A long list of named colours is a `Select`.
 */
export function SwatchGroup<Value extends string>({
  label,
  hideLabel = false,
  value,
  onChange,
  options,
  compact = false,
  action,
  children,
  ...rest
}: SwatchGroupProps<Value>) {
  const name = useId();
  return (
    <fieldset {...rest} className={compact ? "swatch-group swatch-group--compact" : "swatch-group"}>
      <legend className={hideLabel ? "visually-hidden" : "swatch-group__legend"}>{label}</legend>
      <div className="swatch-group__options">
        {options.map((option) => {
          const id = `${name}-${option.value}`;
          const checked = option.value === value;
          const mark = checked ? "check" : option.icon;
          return (
            <span key={option.value} className="swatch-group__option">
              <input
                {...radioProps({ name, value, onChange }, option.value)}
                id={id}
                className="swatch-group__input"
              />
              <label htmlFor={id} className="swatch-group__swatch" title={option.label}>
                <span className="swatch-group__chip">{option.swatch}</span>
                {mark === undefined ? null : (
                  <span className="swatch-group__mark" aria-hidden="true">
                    <Icon name={mark} />
                  </span>
                )}
                <span className="visually-hidden">{option.label}</span>
              </label>
            </span>
          );
        })}
        {action}
      </div>
      {children}
    </fieldset>
  );
}
