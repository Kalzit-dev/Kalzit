import type { ButtonHTMLAttributes, ReactNode, Ref } from "react";
import { CutText } from "./CutText";
import { Icon, type IconName } from "./Icon";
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
   * entry of two or three lines, each cut where it is too long. `entry`: an icon, a name with a
   * line under it, and keys at the end, on one line that never wraps: what can be added. Its name
   * alone, as a string, is cut with an ellipsis where it is too long, whole in its title.
   */
  layout?: "line" | "stack" | "entry";
  /**
   * A muted icon before the words, in a list whose other rows are links with an icon: the row is
   * then as high as a control, and its words stay beside the icon.
   */
  icon?: IconName | undefined;
  /** A quieter fact at the row's end, never cut (a property's values). Part of the row's name. */
  detail?: ReactNode;
  /**
   * In a raised frame of its own, as high as its place, for a few suggestions beside each other
   * (questions to start with) instead of rows under each other.
   */
  framed?: boolean;
  /** `danger` for a row that removes something: its words in the danger tone. */
  tone?: "danger" | undefined;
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
  icon,
  detail,
  framed = false,
  tone,
  className,
  ref,
  children,
  ...rest
}: RowButtonProps) {
  const classes = [
    "row-button",
    layout === "line" ? null : `row-button--${layout}`,
    icon === undefined ? null : "row-button--icon",
    framed ? "row-button--framed" : null,
    tone === "danger" ? "row-button--danger" : null,
    className ?? null,
  ]
    .filter((part) => part !== null)
    .join(" ");
  return (
    <button ref={ref} type="button" className={classes} aria-pressed={pressed} {...rest}>
      {icon === undefined ? null : <Icon name={icon} className="row-button__icon" />}
      {layout === "entry" && typeof children === "string" ? (
        <CutText className="row-button__name" text={children} />
      ) : (
        children
      )}
      {/* The space keeps name and fact apart in the row's name; the gap draws it. */}
      {detail === undefined || detail === null ? null : " "}
      {detail === undefined || detail === null ? null : (
        <span className="row-button__detail">{detail}</span>
      )}
    </button>
  );
}
