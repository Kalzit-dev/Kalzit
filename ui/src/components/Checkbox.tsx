import { type InputHTMLAttributes, type ReactNode, type Ref, useId } from "react";
import { FieldError } from "./Field";

export interface CheckboxProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "className" | "children"> {
  /**
   * The words beside the box; a click on them toggles it. Left out only where the box stands
   * alone (a table's row choice): then it needs an `aria-label` or `aria-labelledby`.
   */
  label?: ReactNode;
  /** A quieter line under the label, read with the box as its description. */
  description?: ReactNode;
  /**
   * What is wrong with the choice, under the description and read with the box. Without a label
   * only the box is marked: say it elsewhere and point `aria-describedby` at it.
   */
  error?: ReactNode;
  /**
   * Says the error at once (`alert`), for one that comes after the fact, as a `Field` does. Off
   * where the form says it already, such as a refused save with its own `FormAlert`.
   */
  announceError?: boolean;
  /** Some but not all of what it stands for are chosen (a "choose all" box over a list). */
  indeterminate?: boolean | undefined;
  /** Further classes for the place it sits in (layout only, never a new look). */
  className?: string | undefined;
  ref?: Ref<HTMLInputElement>;
}

/**
 * A check box: the system's box in the text color, never the accent, with its label as the
 * pointer target (at least 24 px high) and an optional description under it. One native
 * `input type="checkbox"` for the keyboard and screen readers; `onChange` is the input's own.
 * An on/off setting that applies at once is a switch (`settings-switch`), not this. One
 * exception: a box that reads as a check box but means on/off for a screen reader (the panel
 * editor's "transparent", the interplay's give and take) keeps this look and passes
 * `role="switch"` with `aria-checked`; the guard does not count it as a hand-written box.
 */
export function Checkbox({
  label,
  description,
  error,
  announceError = false,
  indeterminate = false,
  className,
  id,
  ref,
  "aria-describedby": describedBy,
  ...rest
}: CheckboxProps) {
  const generated = useId();
  const boxId = id ?? generated;
  const hintId =
    description === undefined || description === null || description === false
      ? undefined
      : `${boxId}-description`;
  const wrong = error !== undefined && error !== null && error !== false;
  const errorId = wrong && label !== undefined ? `${boxId}-error` : undefined;
  const described = [describedBy, errorId, hintId].filter(Boolean).join(" ") || undefined;
  const extra = className === undefined || className === "" ? "" : ` ${className}`;

  const box = (
    <input
      // `indeterminate` exists only as a property of the element, never as an attribute.
      ref={(element) => {
        if (element !== null) {
          element.indeterminate = indeterminate;
        }
        if (typeof ref === "function") {
          // A React 19 ref callback may return its cleanup; hand it back to React.
          return ref(element);
        }
        if (ref) {
          ref.current = element;
        }
        return undefined;
      }}
      type="checkbox"
      id={boxId}
      className={label === undefined ? `checkbox__box${extra}` : "checkbox__box"}
      aria-describedby={described}
      aria-invalid={wrong ? true : undefined}
      {...rest}
    />
  );
  if (label === undefined) {
    return box;
  }
  const alone = hintId === undefined && errorId === undefined;
  const labelled = (
    <label className={alone ? `checkbox${extra}` : "checkbox"} htmlFor={boxId}>
      {box}
      <span className="checkbox__label">{label}</span>
    </label>
  );
  if (alone) {
    return labelled;
  }
  // Description and error stay outside the label: the box is named by its label alone and described
  // by these lines.
  return (
    <div className={`checkbox-field${extra}`}>
      {labelled}
      {hintId === undefined ? null : (
        <span className="checkbox__description" id={hintId}>
          {description}
        </span>
      )}
      {errorId === undefined ? null : (
        <div className="checkbox__error">
          <FieldError id={errorId} announce={announceError}>
            {error}
          </FieldError>
        </div>
      )}
    </div>
  );
}
