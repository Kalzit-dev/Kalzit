import {
  type InputHTMLAttributes,
  type ReactNode,
  type Ref,
  useId,
  useImperativeHandle,
  useRef,
} from "react";
import { FieldError, FieldHint } from "./Field";
import { type RadioChoice, RadioContext, useRadio } from "./radioProps";
import "./radio.css";

export interface RadioGroupProps<Value extends string> {
  /** What is chosen: the group's legend, in a field label's look. */
  label: ReactNode;
  /**
   * The chosen radio's value; null while none is chosen. A value that has no radio (any more)
   * shows none as chosen: say so with `error`.
   */
  value: Value | null;
  /** Called with the value of the radio that was chosen. */
  onChange: (value: Value) => void;
  /** Shown under the group, before any error; both are read with the group. */
  hint?: ReactNode;
  /** What is wrong with the choice (nothing chosen). */
  error?: ReactNode;
  /** A choice is needed: announced with the group. */
  required?: boolean;
  /** The legend is only read out, where a heading above already says it. */
  hideLabel?: boolean;
  /** Under each other, or side by side where there is room (short words in a toolbar). */
  layout?: "stack" | "row";
  /**
   * Cards or tiles side by side: three (one on a phone), four (two on a phone), eight small ones
   * (four on a phone), or as many as have room. Leave it out for one under the other.
   */
  columns?: 3 | 4 | 8 | "fit" | undefined;
  /** The group's id, and the base of the hint's and the error's; generated when left out. */
  id?: string | undefined;
  /** Further classes for the place the group sits in (layout only). */
  className?: string | undefined;
  /** To bring the focus back to the group, after a refusal: the chosen radio, else the first. */
  ref?: Ref<Pick<HTMLElement, "focus">> | undefined;
  /** `Radio`s, `ChoiceCard`s or `PictureTile`s, and other controls that belong to one of them. */
  children: ReactNode;
}

/**
 * One of a few choices in a form, each in words: a fieldset without a frame around `Radio`s. It
 * is one tab stop once a radio is chosen, and the arrow keys move and choose. Two to five short
 * values that apply at once are a `SegmentedControl`, a long list is a `Select`, colours are a
 * `SwatchGroup`.
 */
export function RadioGroup<Value extends string>({
  label,
  value,
  onChange,
  hint,
  error,
  required = false,
  hideLabel = false,
  layout = "stack",
  columns,
  id: givenId,
  className,
  ref,
  children,
}: RadioGroupProps<Value>) {
  const generated = useId();
  const id = givenId ?? generated;
  const name = `${generated}-choice`;
  const fieldset = useRef<HTMLFieldSetElement>(null);
  useImperativeHandle(
    ref,
    () => ({
      focus: (options?: FocusOptions) => {
        // By name: a part under one of the choices may have radios of its own.
        const inputs = fieldset.current?.querySelectorAll<HTMLInputElement>("input:enabled") ?? [];
        const radios = [...inputs].filter((input) => input.name === name);
        (radios.find((radio) => radio.checked) ?? radios[0])?.focus(options);
      },
    }),
    [name],
  );
  const hasHint = hint !== undefined && hint !== null && hint !== false;
  const hasError = error !== undefined && error !== null && error !== false;
  const description = [hasError ? `${id}-error` : null, hasHint ? `${id}-hint` : null]
    .filter((part) => part !== null)
    .join(" ");
  const classes = [
    "radio-field",
    layout === "row" ? "radio-field--row" : null,
    columns === undefined ? null : `radio-field--columns-${columns}`,
    className ?? null,
  ]
    .filter((name) => name !== null)
    .join(" ");
  const group: RadioChoice<string> = {
    name,
    value,
    // A Radio's value is one of the group's: the caller writes both.
    onChange: (next) => onChange(next as Value),
  };
  // A radio group and not just a group, so it can be needed or wrong as a whole.
  const state = {
    role: "radiogroup",
    "aria-required": required ? true : undefined,
    "aria-invalid": hasError ? true : undefined,
  } as const;
  return (
    <fieldset
      ref={fieldset}
      id={id}
      {...state}
      className={classes}
      aria-describedby={description === "" ? undefined : description}
    >
      <legend className={hideLabel ? "visually-hidden" : "field__label"}>{label}</legend>
      <RadioContext value={group}>{children}</RadioContext>
      {hasHint ? <FieldHint id={`${id}-hint`}>{hint}</FieldHint> : null}
      {hasError ? <FieldError id={`${id}-error`}>{error}</FieldError> : null}
    </fieldset>
  );
}

export interface RadioProps
  extends Omit<
    InputHTMLAttributes<HTMLInputElement>,
    "type" | "name" | "value" | "checked" | "onChange" | "className" | "children" | "id"
  > {
  /** The value the group takes when this one is chosen. */
  value: string;
  /** The choice in words; a click on them chooses it. */
  label: ReactNode;
  /** A quieter line under the label, read with the radio as its description. */
  description?: ReactNode;
  /** A quiet word at the end of the line that belongs to the name: a count, a type. */
  detail?: ReactNode;
}

/** One choice of a `RadioGroup`. */
export function Radio({
  value,
  label,
  description,
  detail,
  "aria-describedby": describedBy,
  ...rest
}: RadioProps) {
  const radio = useRadio(value);
  const id = useId();
  const described = description !== undefined && description !== null && description !== false;
  const detailed = detail !== undefined && detail !== null && detail !== false;
  return (
    <label className="radio-field__option">
      <input
        {...rest}
        {...radio}
        className="radio-field__input"
        // The whole line is the pointer target; the name leaves the description out.
        aria-labelledby={detailed ? `${id}-label ${id}-detail` : `${id}-label`}
        aria-describedby={
          [describedBy, described ? `${id}-description` : null].filter(Boolean).join(" ") ||
          undefined
        }
      />
      <span className="radio-field__text">
        <span id={`${id}-label`}>{label}</span>
        {described ? (
          <span className="radio-field__description" id={`${id}-description`}>
            {description}
          </span>
        ) : null}
      </span>
      {detailed ? (
        <span className="radio-field__detail" id={`${id}-detail`}>
          {detail}
        </span>
      ) : null}
    </label>
  );
}
