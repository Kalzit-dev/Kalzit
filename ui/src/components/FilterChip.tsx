import { type ButtonHTMLAttributes, type ReactNode, type Ref, type RefObject, useRef } from "react";
import { Icon } from "./Icon";
import { useRemovalFocus } from "./useRemovalFocus";
import "./filterChip.css";

/**
 * The filters that apply now, as a list of chips. When one is removed, the focus goes to the next
 * one's remove button, or to `afterLast` ("Add filter") after the last. Keep it in the page while
 * there are none, so that works.
 */
export function FilterChips({
  label,
  afterLast,
  children,
}: {
  /** Names the list ("Filters"). */
  label: string;
  /** What takes the focus when the last filter is removed ("Add filter"). */
  afterLast: RefObject<HTMLElement | null>;
  /** `FilterChip`s. */
  children: ReactNode;
}) {
  const ref = useRef<HTMLUListElement>(null);
  const keepPlace = useRemovalFocus(ref, ".applied-filter__remove", () => afterLast.current);
  return (
    <ul
      ref={ref}
      className="applied-filters"
      aria-label={label}
      onFocusCapture={keepPlace}
      onClickCapture={keepPlace}
    >
      {children}
    </ul>
  );
}

/**
 * One filter: its parts, each a button that opens the filter's popup (`FilterChipPart` with a
 * `Popover`, `align="start"` and `hideTitle`), and a button that removes it.
 */
export function FilterChip({
  removeLabel,
  onRemove,
  resting = false,
  children,
}: {
  /** The remove button's name, with the filter in it ("Remove region = eu"). */
  removeLabel: string;
  /** Takes the filter away. */
  onRemove: () => void;
  /** It does nothing now (its field is not in the result): muted. Say why in the part's text. */
  resting?: boolean;
  /** One `FilterChipPart`, or one per part that can be changed on its own. */
  children: ReactNode;
}) {
  return (
    <li className="applied-filter" data-resting={resting ? "true" : undefined}>
      {children}
      <button
        type="button"
        className="applied-filter__remove"
        aria-label={removeLabel}
        title={removeLabel}
        onClick={onRemove}
      >
        <Icon name="close" />
      </button>
    </li>
  );
}

export interface FilterChipPartProps
  extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "className" | "type"> {
  /** Whether its popup is open. */
  open: boolean;
  /** `sign`: a comparison, short and muted. `value`: what is searched, in a stronger weight. */
  tone?: "plain" | "sign" | "value";
  /** After the text, muted: how many match ("12 of 40"). */
  count?: ReactNode;
  /** The button, for a popup that is placed against it. */
  ref?: Ref<HTMLButtonElement> | undefined;
  /** The part's text; it ends in an ellipsis where it is too long. */
  children: ReactNode;
}

/** A part of a filter's chip: a button that opens the popup at this part. */
export function FilterChipPart({
  open,
  tone = "plain",
  count,
  ref,
  children,
  ...rest
}: FilterChipPartProps) {
  return (
    <button
      aria-haspopup="dialog"
      {...rest}
      ref={ref}
      type="button"
      className={
        tone === "plain"
          ? "applied-filter__part"
          : `applied-filter__part applied-filter__part--${tone}`
      }
      aria-expanded={open}
    >
      <span className="applied-filter__text">{children}</span>
      {count === undefined ? null : <span className="applied-filter__count">{count}</span>}
    </button>
  );
}
