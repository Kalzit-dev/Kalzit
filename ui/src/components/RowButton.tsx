import type { ButtonHTMLAttributes, ReactNode, Ref } from "react";
import "./rowButton.css";

export interface RowButtonProps
  extends Omit<
    ButtonHTMLAttributes<HTMLButtonElement>,
    "type" | "className" | "children" | "aria-pressed"
  > {
  /** It is the chosen one of its list, or one of several that can be chosen (`aria-pressed`). */
  pressed?: boolean | undefined;
  /**
   * `line` (default): name and details on one line that wraps. `stack`: under each other, for an
   * entry of two or three lines, each cut where it is too long.
   */
  layout?: "line" | "stack";
  /**
   * Further classes for the place it sits in (layout only). A tree sets
   * `--row-button-indent` with them, how far the text of a deeper step stands in.
   */
  className?: string | undefined;
  ref?: Ref<HTMLButtonElement>;
  children: ReactNode;
}

/**
 * A row of a list that is a button as a whole: a query that loads, a step of a plan that shows its
 * details. Rows that lead to a page are links in a `List`; an entry of a menu is a `MenuItem`.
 */
export function RowButton({
  pressed,
  layout = "line",
  className,
  ref,
  children,
  ...rest
}: RowButtonProps) {
  const base = layout === "stack" ? "row-button row-button--stack" : "row-button";
  return (
    <button
      ref={ref}
      type="button"
      className={className === undefined ? base : `${base} ${className}`}
      aria-pressed={pressed}
      {...rest}
    >
      {children}
    </button>
  );
}
