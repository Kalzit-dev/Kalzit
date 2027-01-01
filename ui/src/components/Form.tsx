import type { FormEvent, HTMLAttributes, ReactNode, Ref } from "react";

export interface FormProps extends Omit<HTMLAttributes<HTMLElement>, "className" | "onSubmit"> {
  /**
   * Sends the form, by its submit button or Enter in a field; the page does not load again. Left
   * out where nothing is sent (fields that apply at once, a dialog whose button does the work):
   * then it is no form, and Enter in a field does nothing. Give it from the start or never: when
   * it comes or goes the fields are built anew and lose what was typed. A form that may not be
   * sent now keeps it and turns its submit button off.
   */
  onSubmit?: ((event: FormEvent<HTMLFormElement>) => void) | undefined;
  /** Further classes for the place it sits in (layout only). */
  className?: string | undefined;
  /** The form itself, to bring the focus to its first wrong field; only with `onSubmit`. */
  ref?: Ref<HTMLFormElement> | undefined;
  children: ReactNode;
}

/**
 * Fields under each other with the kit's gap. The checks and their words are the app's (`Field`
 * `error`), never the browser's bubbles. A dialog with fields, Cancel and one submit is a
 * `FormDialog`.
 */
export function Form({ onSubmit, className, ref, children, ...rest }: FormProps) {
  const classes = className === undefined ? "form" : `form ${className}`;
  if (onSubmit === undefined) {
    return (
      <div
        // A name needs a role to stand on.
        role={(rest["aria-label"] ?? rest["aria-labelledby"]) === undefined ? undefined : "group"}
        {...rest}
        className={classes}
      >
        {children}
      </div>
    );
  }
  return (
    <form
      {...rest}
      ref={ref}
      className={classes}
      noValidate
      onSubmit={(event) => {
        // React also hands on the submit of a dialog opened from inside; that is not this form's.
        if (event.target !== event.currentTarget) {
          return;
        }
        event.preventDefault();
        onSubmit(event);
      }}
    >
      {children}
    </form>
  );
}

/** The buttons at the end of a `Form`: the submit first, then the quieter ones. */
export function FormActions({
  className,
  children,
}: {
  /** Further classes for the place it sits in (layout only). */
  className?: string | undefined;
  children: ReactNode;
}) {
  return (
    <div className={className === undefined ? "form__actions" : `form__actions ${className}`}>
      {children}
    </div>
  );
}
