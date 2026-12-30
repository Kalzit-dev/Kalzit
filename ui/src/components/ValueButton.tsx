import type { ButtonHTMLAttributes, ReactNode, Ref } from "react";
import "./valueButton.css";

export interface ValueButtonProps
  extends Omit<
    ButtonHTMLAttributes<HTMLButtonElement>,
    "type" | "className" | "children" | "aria-pressed" | "aria-current"
  > {
  /**
   * `name` (default): the name of a thing, underlined on hover, as the names that open a table's
   * row. `value`: a value of the data that does something (sets a variable), with a dotted line
   * at rest, so it is told from the values beside it.
   */
  look?: "name" | "value";
  /** It stands for something that can be selected, several at a time (`aria-pressed`). */
  pressed?: boolean | undefined;
  /** The one of its list that is shown now, or the step of a way (`aria-current`). */
  current?: boolean | "step" | undefined;
  /** Ids and keys: the monospaced font, without ligatures. */
  mono?: boolean;
  /** The name that opens a row: the medium weight of the names in a table. */
  strong?: boolean;
  /** On one line, cut with an ellipsis where the place is narrower. Give the text as `title`. */
  cut?: boolean;
  /**
   * How it reaches the least pointer target. `line`: it is that high, for a list with room
   * between its lines. `pad`: a transparent rim around it that moves nothing, for a table's row.
   * Without it the place is the target: a row that is clicked as a whole.
   */
  target?: "line" | "pad" | undefined;
  /** Further classes for the place it sits in (layout only, never a new look). */
  className?: string | undefined;
  ref?: Ref<HTMLButtonElement>;
  children: ReactNode;
}

/**
 * A value or a name that is a button and reads as text: a cell of a table, a field of a document,
 * a node's name in a sheet. It has no size, color or font of its own, so a row measured with the
 * plain text keeps its height with the button. An action in words is a `Button`, a link inside a
 * sentence its variant `link`, a chip that filters a `Tag`.
 */
export function ValueButton({
  look = "name",
  pressed,
  current = false,
  mono = false,
  strong = false,
  cut = false,
  target,
  className,
  ref,
  children,
  ...rest
}: ValueButtonProps) {
  // Joined by hand, without a list per call: a table draws one per row while it scrolls.
  let classes = look === "value" ? "value-button value-button--value" : "value-button";
  if (mono) classes += " value-button--mono";
  if (strong) classes += " value-button--strong";
  if (cut) classes += " value-button--cut";
  if (target === "line") classes += " value-button--line";
  if (target === "pad") classes += " target-pad";
  if (className !== undefined) classes += ` ${className}`;
  return (
    <button
      ref={ref}
      type="button"
      className={classes}
      aria-pressed={pressed}
      aria-current={current === "step" ? "step" : current ? "true" : undefined}
      {...rest}
    >
      {children}
    </button>
  );
}
