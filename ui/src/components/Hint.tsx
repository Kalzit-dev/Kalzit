import type { HTMLAttributes, ReactNode, Ref } from "react";

interface HintProps extends Omit<HTMLAttributes<HTMLParagraphElement>, "className"> {
  className?: string | undefined;
  children?: ReactNode;
  /** For a hint that takes the focus, such as an empty list's line after its last row is gone. */
  ref?: Ref<HTMLParagraphElement> | undefined;
  /**
   * A hint that only explains keys ("Ctrl+Enter runs"): left out on a touch screen without a
   * keyboard pointer (phone audit D10).
   */
  keyboardOnly?: boolean | undefined;
}

/**
 * Muted, smaller text: a short explanation under a group of controls, a note in a dialog, an empty
 * list's line. A field's own hint goes in `<Field hint>`, which wires it to the control; give a
 * Hint an `id` where a control outside a Field points at it with `aria-describedby`.
 */
export function Hint({ className, children, keyboardOnly = false, ...rest }: HintProps) {
  const classes = ["hint", keyboardOnly ? "keyboard-only" : null, className ?? null]
    .filter((name) => name !== null)
    .join(" ");
  return (
    <p className={classes} {...rest}>
      {children}
    </p>
  );
}
