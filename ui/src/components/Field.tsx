import {
  type CSSProperties,
  createContext,
  type InputHTMLAttributes,
  type ReactNode,
  type Ref,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
  use,
  useId,
} from "react";
import { Icon } from "./Icon";

/** What a field hands to its control: the id its label points at, and the texts that describe it. */
export interface FieldControlProps extends FieldWiring {
  /** The id of the label itself, for a control that no `htmlFor` can name (a `SegmentedControl`). */
  labelId?: string | undefined;
}

/** The part of it that a native control takes as attributes. */
interface FieldWiring {
  id: string;
  "aria-describedby"?: string | undefined;
  "aria-invalid"?: true | undefined;
  "aria-required"?: true | undefined;
}

/** Set by `Field`, and by the kit's `SettingRow`, which labels a control in a layout of its own. */
export const FieldContext = createContext<FieldControlProps | null>(null);

/**
 * The props a control inside a `<Field>` needs: its id (the label's `htmlFor`), and the hint and
 * error as its description. Outside a field it returns nothing. `Input`, `Textarea` and
 * `NativeSelect` use it; another control (the kit's `Select`, a code editor) spreads it itself.
 */
export function useFieldControl(): FieldWiring | null {
  const field = use(FieldContext);
  if (field === null) {
    return null;
  }
  const { labelId: _, ...wiring } = field;
  return wiring;
}

/**
 * The id of a control. Inside a field it is always the field's, so the label stays wired to it:
 * an id goes on the `<Field>`, never on its control. Outside a field the control's own.
 */
export function controlId(field: FieldWiring | null, own: string | undefined): string | undefined {
  if (field === null) {
    return own;
  }
  if (
    own !== undefined &&
    own !== field.id &&
    import.meta.env.DEV &&
    import.meta.env.MODE !== "test"
  ) {
    // biome-ignore lint/suspicious/noConsole: a note for developers only, never in a build
    console.warn(
      `A control inside a Field has its own id "${own}"; put the id on the Field instead.`,
    );
  }
  return field.id;
}

/** Joins the field's description with one the control brings itself. */
export function describedBy(
  field: FieldWiring | null,
  own: string | undefined,
): string | undefined {
  const joined = [field?.["aria-describedby"], own].filter(Boolean).join(" ");
  return joined === "" ? undefined : joined;
}

/**
 * What a control of the kit carries: the field's wiring, then its own attributes, then the id,
 * the class (`base` plus its own) and the description joined from both.
 */
function controlProps<T extends { "aria-describedby"?: string | undefined }>(
  field: FieldWiring | null,
  rest: T,
  base: string,
  className: string | undefined,
  id: string | undefined,
) {
  return {
    ...field,
    ...rest,
    id: controlId(field, id),
    className: className === undefined ? base : `${base} ${className}`,
    "aria-describedby": describedBy(field, rest["aria-describedby"]),
  };
}

export interface FieldProps {
  label: ReactNode;
  /**
   * Shown under the control, before any error, so rules are known before the first attempt; under
   * the control, so fields with and without a hint keep their controls on one line side by side.
   */
  hint?: ReactNode;
  /** What is wrong with the value; marks the control invalid. */
  error?: ReactNode;
  /**
   * Says the error at once (`alert`), for one that comes after the fact: a server's refusal of
   * what was sent, while the focus is elsewhere. Off for a check that runs while someone types.
   */
  announceError?: boolean;
  /** The value is needed: announced with the control (`aria-required`). */
  required?: boolean;
  /**
   * The field shows a value instead of a control (an address that cannot be changed here): the
   * label names the group, the hint describes it.
   */
  readOnlyValue?: boolean;
  /** At the end of the label's line: a link that belongs to the field ("Forgot password?"). */
  labelEnd?: ReactNode;
  /** Further classes for the place the field sits in (layout only). */
  className?: string | undefined;
  /**
   * The id of the control; generated when left out. It goes here, not on the control: inside a
   * field the control always takes the field's id, so the label points at it.
   */
  id?: string | undefined;
  children: ReactNode;
}

/**
 * Label, control, hint and error, wired for assistive technology: the label names the control,
 * and the error and the hint are read with it when it receives focus. The control is a child
 * that reads the field through `useFieldControl` (`Input`, `Textarea`, `NativeSelect`, `Select`).
 */
export function Field({
  label,
  hint,
  error,
  announceError = false,
  required = false,
  readOnlyValue = false,
  labelEnd,
  className,
  id: givenId,
  children,
}: FieldProps) {
  const generated = useId();
  const id = givenId ?? generated;
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const labelId = `${id}-label`;
  const hasHint = hint !== undefined && hint !== null && hint !== false;
  const hasError = error !== undefined && error !== null && error !== false;
  const description = [hasError ? errorId : null, hasHint ? hintId : null]
    .filter((part) => part !== null)
    .join(" ");
  const classes = className === undefined ? "field" : `field ${className}`;
  const footer = (
    <>
      {hasHint ? (
        <p className="field__hint" id={hintId}>
          {hint}
        </p>
      ) : null}
      {hasError ? (
        <FieldError id={errorId} announce={announceError}>
          {error}
        </FieldError>
      ) : null}
    </>
  );

  if (readOnlyValue) {
    return (
      // biome-ignore lint/a11y/useSemanticElements: a fieldset groups controls; this names a value that has none.
      <div
        className={classes}
        role="group"
        aria-labelledby={labelId}
        aria-describedby={description === "" ? undefined : description}
      >
        <span className="field__label" id={labelId}>
          {label}
        </span>
        {children}
        {footer}
      </div>
    );
  }

  const control: FieldControlProps = {
    id,
    "aria-describedby": description === "" ? undefined : description,
    "aria-invalid": hasError ? true : undefined,
    "aria-required": required ? true : undefined,
  };
  const name = (
    <label className="field__label" htmlFor={id}>
      {label}
    </label>
  );
  return (
    <div className={classes}>
      {labelEnd === undefined ? (
        name
      ) : (
        <div className="field__label-row">
          {name}
          {labelEnd}
        </div>
      )}
      <FieldContext value={control}>{children}</FieldContext>
      {footer}
    </div>
  );
}

/**
 * A group's name in the label's look, where a `FieldGroup` does not fit: a fieldset whose own
 * layout places its controls (check boxes that wrap, rows of a list) takes it as its `legend`, or
 * as a `span` it points at with `aria-labelledby`. As `h4` it heads a small section among fields.
 * It draws the name only.
 */
export function FieldLabel({
  as: Element = "legend",
  id,
  children,
}: {
  /** A `legend` in a fieldset, a `span` for `aria-labelledby`, a heading in a list of parts. */
  as?: "legend" | "span" | "h4";
  /** For the `aria-labelledby` of the group it names. */
  id?: string | undefined;
  children: ReactNode;
}) {
  return (
    <Element className="field__label" id={id}>
      {children}
    </Element>
  );
}

/**
 * A hint line under a control or a group, in the field's look, for a control the field cannot
 * wrap (a row of controls, a code editor). Give the control `aria-describedby={id}`.
 */
export function FieldHint({
  as: Element = "p",
  id,
  title,
  truncate = false,
  children,
}: {
  /** `span` inside a line of text or an `<output>`, where no paragraph may stand. */
  as?: "p" | "span";
  id?: string | undefined;
  /** The whole text as a tooltip, where the line is cut short (`truncate`). */
  title?: string | undefined;
  /** One line that ends in an ellipsis where there is no room (a toolbar); give a `title` too. */
  truncate?: boolean;
  children: ReactNode;
}) {
  return (
    <Element className={truncate ? "field__hint truncate" : "field__hint"} id={id} title={title}>
      {children}
    </Element>
  );
}

/**
 * An error line in the field's look: the alert icon and the words. Announced at once (`alert`)
 * unless `announce` is off (an error that stands from the start, such as a failed load). Give the
 * control or group it belongs to `aria-describedby={id}`; a whole page's or form's problem is a
 * `FormAlert`, not this.
 */
export function FieldError({
  id,
  title,
  truncate = false,
  announce = true,
  className,
  children,
}: {
  id?: string | undefined;
  /** The whole text as a tooltip, where the line is cut short (`truncate`). */
  title?: string | undefined;
  /** One line that ends in an ellipsis where there is no room (a toolbar); give a `title` too. */
  truncate?: boolean;
  announce?: boolean;
  /** Further classes for the place it sits in (layout only). */
  className?: string | undefined;
  children: ReactNode;
}) {
  return (
    <p
      className={className === undefined ? "field__error" : `field__error ${className}`}
      id={id}
      title={title}
      role={announce ? "alert" : undefined}
    >
      <Icon name="alert" />
      <span className={truncate ? "truncate" : undefined}>{children}</span>
    </p>
  );
}

export interface FieldGroupProps {
  /** The group's name: the fieldset's legend, in the label's look. */
  label: ReactNode;
  /** Shown under the controls, before any error. */
  hint?: ReactNode;
  /** What is wrong with the group as a whole (two rows that clash, nothing chosen). */
  error?: ReactNode;
  /** Further classes for the place the group sits in and its rows' layout. */
  className?: string | undefined;
  /** The id base for the hint and the error; generated when left out. */
  id?: string | undefined;
  children: ReactNode;
}

/**
 * A field of several controls (label rows, a list of checkboxes, a time and its unit): a
 * fieldset without a frame whose legend names the group, with a hint and an error under it, both
 * describing the group. Each control inside still has its own name.
 */
export function FieldGroup({
  label,
  hint,
  error,
  className,
  id: givenId,
  children,
}: FieldGroupProps) {
  const generated = useId();
  const id = givenId ?? generated;
  const hasHint = hint !== undefined && hint !== null && hint !== false;
  const hasError = error !== undefined && error !== null && error !== false;
  const description = [hasError ? `${id}-error` : null, hasHint ? `${id}-hint` : null]
    .filter((part) => part !== null)
    .join(" ");
  return (
    <fieldset
      className={className === undefined ? "field field--group" : `field field--group ${className}`}
      aria-describedby={description === "" ? undefined : description}
    >
      <legend className="field__label">{label}</legend>
      {children}
      {hasHint ? <FieldHint id={`${id}-hint`}>{hint}</FieldHint> : null}
      {hasError ? <FieldError id={`${id}-error`}>{error}</FieldError> : null}
    </fieldset>
  );
}

/**
 * A second control in a `Field` (a picker that adds one more value under the first): its own id
 * and its own name, which is only read out, and the field's hint, error and required state.
 */
export function FieldPart({
  label,
  id: givenId,
  children,
}: {
  /** Names this control; the field's label names the first one. */
  label: ReactNode;
  /** The control's id; generated when left out. */
  id?: string | undefined;
  /** One control that reads the field through `useFieldControl`. */
  children: ReactNode;
}) {
  const field = useFieldControl();
  const generated = useId();
  const id = givenId ?? generated;
  return (
    <>
      <label className="visually-hidden" htmlFor={id}>
        {label}
      </label>
      <FieldContext value={{ ...field, id }}>{children}</FieldContext>
    </>
  );
}

type Without<T> = Omit<T, "className" | "id">;

export interface InputProps extends Without<InputHTMLAttributes<HTMLInputElement>> {
  /** Code, addresses and keys: the monospaced font, without ligatures. */
  mono?: boolean;
  /**
   * Stays out of the `<Field>` around it: its own id, name and description. For an input that is
   * a part of another control (the search in a select's list), whose id the field's label names.
   */
  standalone?: boolean;
  /** Further classes for the place it sits in (layout only). */
  className?: string | undefined;
  /** Its id; inside a `<Field>` the field gives it one. */
  id?: string | undefined;
  ref?: Ref<HTMLInputElement> | undefined;
}

/**
 * The wheel over a focused number field scrolls the page and leaves the number alone. A browser
 * steps the number right after the event unless the field is read-only, which it is until then;
 * the event itself stays, so the page scrolls on.
 */
function keepNumber(input: HTMLInputElement) {
  if (input.type !== "number" || input.readOnly) return;
  input.readOnly = true;
  setTimeout(() => {
    input.readOnly = false;
  }, 0);
}

/** A text input in the kit's look; inside a `<Field>` it is labelled and described by it. */
export function Input({
  mono = false,
  standalone = false,
  className,
  id,
  ref,
  onWheel,
  ...rest
}: InputProps) {
  const base = mono ? "input input--mono" : "input";
  const field = useFieldControl();
  return (
    <input
      ref={ref}
      {...controlProps(standalone ? null : field, rest, base, className, id)}
      onWheel={(event) => {
        keepNumber(event.currentTarget);
        onWheel?.(event);
      }}
    />
  );
}

export interface TextareaProps extends Without<TextareaHTMLAttributes<HTMLTextAreaElement>> {
  mono?: boolean;
  /** As high as its text, broken anywhere: for a link to read and copy, whose end matters too. */
  whole?: boolean;
  /** Grows with its text from `minRows` to `maxRows` lines, then scrolls; no handle to resize. */
  autoGrow?: boolean;
  /** The least height with `autoGrow`, in lines (1). */
  minRows?: number;
  /** The greatest height with `autoGrow`, in lines (8). */
  maxRows?: number;
  /** Without a frame of its own, inside a box that has one and shows the focus (Composer). */
  bare?: boolean;
  /** Further classes for the place it sits in (layout only). */
  className?: string | undefined;
  /** Its id; inside a `<Field>` the field gives it one. */
  id?: string | undefined;
  ref?: Ref<HTMLTextAreaElement> | undefined;
}

/** A multi-line text input in the kit's look. */
export function Textarea({
  mono = false,
  whole = false,
  autoGrow = false,
  minRows = 1,
  maxRows = 8,
  bare = false,
  className,
  id,
  ref,
  ...rest
}: TextareaProps) {
  const base = [
    "input",
    mono ? "input--mono" : null,
    whole ? "input--whole" : null,
    autoGrow ? "input--grow" : null,
    bare ? "input--bare" : null,
  ]
    .filter((part) => part !== null)
    .join(" ");
  const lines = { "--input-rows-min": minRows, "--input-rows-max": maxRows } as CSSProperties;
  return (
    <textarea
      ref={ref}
      {...controlProps(useFieldControl(), rest, base, className, id)}
      // The rows count where the browser cannot size a field by its content.
      {...(autoGrow ? { rows: minRows, style: { ...lines, ...rest.style } } : {})}
    />
  );
}

export interface NativeSelectProps extends Without<SelectHTMLAttributes<HTMLSelectElement>> {
  /** Further classes for the place it sits in (layout only). */
  className?: string | undefined;
  /** Its id; inside a `<Field>` the field gives it one. */
  id?: string | undefined;
  ref?: Ref<HTMLSelectElement> | undefined;
}

/**
 * The browser's own select in the kit's look, for short fixed lists where the system's list is
 * wanted (a page size); longer or searchable lists use the kit's `Select`.
 */
export function NativeSelect({ className, id, ref, ...rest }: NativeSelectProps) {
  return <select ref={ref} {...controlProps(useFieldControl(), rest, "select", className, id)} />;
}
