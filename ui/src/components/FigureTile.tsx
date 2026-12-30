import type { ReactNode } from "react";
import { useEllipsisTitle } from "./useEllipsisTitle";
import "./figureTile.css";

/**
 * A row of figure tiles: a few numbers that sum up the page above its list (shares,
 * provisioning, an import report, SCIM activity). The tile is the one of Start without its
 * drawing: a raised card, a muted sentence-case label, the number, and an optional muted note.
 */
export function FigureTiles({
  label,
  className,
  narrow = false,
  pairs = false,
  children,
}: {
  /** Names the row for screen readers where the heading above does not. */
  label?: string;
  className?: string;
  /** Four tiles that stay in one row in a narrow column: a card's minimum, not a field's. */
  narrow?: boolean;
  /** Four tiles, two by two until all four fit in a row: never three and a lonely fourth. */
  pairs?: boolean;
  children: ReactNode;
}) {
  const classes = ["figure-tiles"];
  if (narrow) classes.push("figure-tiles--narrow");
  if (pairs) classes.push("figure-tiles--pairs");
  if (className !== undefined) classes.push(className);
  return (
    <ul className={classes.join(" ")} aria-label={label}>
      {children}
    </ul>
  );
}

/** One figure: what it counts, the value, and a line that explains or lists it. */
export function FigureTile({
  label,
  value,
  note,
  small = false,
  onPress,
  pressed,
}: {
  label: ReactNode;
  value: ReactNode;
  note?: ReactNode;
  /** A value that is a date or a sentence rather than a number, set a step smaller. */
  small?: boolean;
  /** Makes the whole tile a button: it filters the list under it. */
  onPress?: (() => void) | undefined;
  /** With `onPress`: whether its filter is on, a quiet tint (`aria-pressed`). */
  pressed?: boolean | undefined;
}) {
  // Only a label that is plain text has a text to show whole; anything else names itself.
  const cut = useEllipsisTitle<HTMLSpanElement>(typeof label === "string" ? label : "", {
    lines: true,
  });
  // The spaces keep the parts apart in a tile button's name; the grid layout drops them.
  const content = (
    <>
      <span
        ref={cut.ref}
        className="figure-tile__label"
        title={typeof label === "string" ? cut.title : undefined}
      >
        {label}
      </span>{" "}
      <span
        className={small ? "figure-tile__value figure-tile__value--small" : "figure-tile__value"}
      >
        {value}
      </span>{" "}
      {note === undefined || note === null ? null : (
        <span className="figure-tile__note">{note}</span>
      )}
    </>
  );
  if (onPress === undefined) {
    return <li className="figure-tile">{content}</li>;
  }
  return (
    <li className="figure-tiles__item">
      <button
        type="button"
        className="figure-tile figure-tile--button"
        aria-pressed={pressed}
        onClick={onPress}
      >
        {content}
      </button>
    </li>
  );
}
