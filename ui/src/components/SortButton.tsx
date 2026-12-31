import type { ButtonHTMLAttributes, ReactNode } from "react";
import { Icon } from "./Icon";
import "./sortButton.css";

/** Which way a column is sorted; `none` for a column that can be sorted but is not. */
export type TableSort = "ascending" | "descending" | "none";

export interface SortButtonProps
  extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "type" | "className" | "children"> {
  /** How the column is sorted now; the head cell around it says it with `aria-sort`. */
  sort: TableSort;
  /**
   * `inline` (default): the name with its mark, inside a head cell with a padding of its own.
   * `fill`: the button is the whole head cell, as high as `--sort-button-height` (the measured
   * row of a data grid), a long name is cut and its mark stays in sight; the text is then the
   * name's title.
   */
  look?: "inline" | "fill";
  /** The mark after the name: the lists' arrow, or the small chevron of data grids and legends. */
  mark?: "arrow" | "chevron";
  /** With `look="fill"`: the name at the cell's end, over a column of numbers. */
  end?: boolean;
  /** With `target="pad"` it takes the least pointer target without moving its row. */
  target?: "pad" | undefined;
  children: ReactNode;
}

/**
 * The name of a column that sorts by it. A `Table` brings it with its `TableHeader`; it is used on
 * its own only in the head cell of a table the kit does not draw: the measured rows of the table
 * panel, a chart's legend, a list of traces.
 */
export function SortButton({
  sort,
  look = "inline",
  mark = look === "fill" ? "chevron" : "arrow",
  end = false,
  target,
  children,
  ...rest
}: SortButtonProps) {
  const down = sort === "descending";
  const classes = [
    "sort-button",
    look === "fill" ? "sort-button--fill" : null,
    end ? "sort-button--end" : null,
    target === "pad" ? "target-pad" : null,
  ]
    .filter((part) => part !== null)
    .join(" ");
  return (
    <button type="button" className={classes} {...rest}>
      {look === "fill" ? (
        <span
          className="sort-button__name"
          title={typeof children === "string" ? children : undefined}
        >
          {children}
        </span>
      ) : (
        children
      )}
      {sort === "none" ? null : mark === "arrow" ? (
        <Icon name={down ? "arrowDown" : "arrowUp"} />
      ) : (
        <Icon
          name={down ? "chevronDown" : "chevronUp"}
          size="small"
          className="sort-button__chevron"
        />
      )}
    </button>
  );
}
