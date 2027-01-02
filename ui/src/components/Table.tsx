import {
  createContext,
  type HTMLAttributes,
  type ReactNode,
  type TdHTMLAttributes,
  type ThHTMLAttributes,
  use,
  useCallback,
} from "react";
import { useI18n } from "../i18n/i18n";
import {
  type ColumnShare,
  type ColumnStep,
  ListRoomProvider,
  shareColumns,
  useListRoom,
  useMeasuredRoom,
} from "./ListArea";
import { SortButton, type TableSort } from "./SortButton";
import { STACK_ROLES } from "./stackTable";
import { useScrollStop } from "./useScrollStop";
import "./table.css";

/** How a table sits on a phone: its rows stack into small cards of lines. */
interface TableLook {
  stack: boolean;
}

const TableContext = createContext<TableLook>({ stack: false });

/** The roles a part of a stacking table spells out, and none for a plain one. */
function roles<K extends keyof typeof STACK_ROLES>(look: TableLook, part: K) {
  return look.stack ? STACK_ROLES[part] : {};
}

function join(...parts: (string | false | null | undefined)[]): string {
  return parts.filter((part) => typeof part === "string" && part !== "").join(" ");
}

export interface TableProps extends Omit<HTMLAttributes<HTMLTableElement>, "className"> {
  /**
   * On phones (below 48rem) each row becomes a small card of lines: the first cell, then every
   * other cell after its column's name (`TableCell label`). The table roles are spelled out, so a
   * screen reader still hears rows, columns and headers once the display changes. On by default
   * (phone audit D2); a data grid (`grid`) never stacks.
   */
  stack?: boolean;
  /**
   * A data grid (query results): it keeps its columns on a phone and scrolls sideways inside its
   * TableScroll, marked `data-grid`.
   */
  grid?: boolean;
  /** Rows at the control height with less padding, for tables inside panels and dialogs. */
  compact?: boolean;
  /**
   * A list over the whole width: its columns share the table's width as their headers say
   * (`TableHeader share`), and columns with a `step` join where there is room. The table stands
   * in a `TableScroll`, whose width decides.
   */
  shared?: boolean;
  /** Further classes for the place the table sits in (layout only). */
  className?: string | undefined;
  children: ReactNode;
}

/**
 * A list as a table in the kit's look (board KitCss087, frame 8): one hairline frame with soft
 * corners on the raised surface, a quiet header row, rows with hairlines between them and a
 * neutral tint on hover. Built from `TableHead`, `TableBody`, `TableRow`, `TableHeader` and
 * `TableCell`; a header takes `sort` to sort by its column.
 */
export function Table({
  stack = true,
  grid = false,
  compact = false,
  shared = false,
  className,
  children,
  ...rest
}: TableProps) {
  const look = { stack: stack && !grid };
  return (
    <TableContext value={look}>
      <table
        ref={shared ? shareColumns : undefined}
        data-columns={shared ? "" : undefined}
        className={join(
          "table",
          look.stack && "table--stack",
          compact && "table--compact",
          className,
        )}
        data-grid={grid ? "" : undefined}
        {...roles(look, "table")}
        {...rest}
      >
        {children}
      </table>
    </TableContext>
  );
}

/** The header row group. */
export function TableHead({ children }: { children: ReactNode }) {
  return <thead {...roles(use(TableContext), "rowgroup")}>{children}</thead>;
}

/** The body row group. */
export function TableBody({ children }: { children: ReactNode }) {
  return <tbody {...roles(use(TableContext), "rowgroup")}>{children}</tbody>;
}

export type TableRowProps = Omit<HTMLAttributes<HTMLTableRowElement>, "className">;

/** One row. */
export function TableRow({ children, ...rest }: TableRowProps) {
  return (
    <tr {...roles(use(TableContext), "row")} {...rest}>
      {children}
    </tr>
  );
}

export type { TableSort };

export interface TableHeaderProps
  extends Omit<ThHTMLAttributes<HTMLTableCellElement>, "className" | "scope"> {
  /**
   * The column can be sorted: the header becomes a button that calls `onSort`, and the column
   * announces how it is sorted (`aria-sort`); an arrow shows it next to the name.
   */
  sort?: TableSort | undefined;
  onSort?: (() => void) | undefined;
  /** The column of row actions: its cells align at the end. */
  actions?: boolean;
  /**
   * In a `shared` table: the `name` takes two shares of the width, a column of controls (`fit`,
   * as `actions` always is) only what it needs, every other column one share.
   */
  share?: ColumnShare | undefined;
  /** In a `shared` table: shown from 1500 px (2) or 2600 px (3) of the list's width on. */
  step?: ColumnStep | undefined;
  /** A column of numbers: heading and values at the end. */
  numeric?: boolean;
  children?: ReactNode;
}

/** A column header (`scope="col"`). Without visible text it needs a visually hidden name. */
export function TableHeader({
  sort,
  onSort,
  actions = false,
  share = actions ? "fit" : undefined,
  step,
  numeric = false,
  children,
  ...rest
}: TableHeaderProps) {
  const look = use(TableContext);
  const room = useListRoom();
  if (step !== undefined && room < step) {
    return null;
  }
  const sortable = sort !== undefined && onSort !== undefined;
  return (
    <th
      scope="col"
      className={actions ? "table__actions" : numeric ? "table__number" : undefined}
      data-share={share}
      aria-sort={sortable && sort !== "none" ? sort : undefined}
      {...roles(look, "columnheader")}
      {...rest}
    >
      {sortable ? (
        <SortButton sort={sort} onClick={onSort}>
          {children}
        </SortButton>
      ) : (
        children
      )}
    </th>
  );
}

export interface TableCellProps extends Omit<TdHTMLAttributes<HTMLTableCellElement>, "className"> {
  /**
   * The column's name, shown before the value when a stacking table stacks on a phone. Leave it
   * out on the first cell (the row's name) and on the actions.
   */
  label?: string | undefined;
  /** Secondary text: muted. */
  muted?: boolean;
  /** The row's actions: at the end, on one line. */
  actions?: boolean;
  /** A value that may be empty: a stacked row leaves no empty line for it. */
  optional?: boolean;
  /** The step of its column, as the header's. */
  step?: ColumnStep | undefined;
  /** A number: at the end, with figures of one width. */
  numeric?: boolean;
  children?: ReactNode;
}

/** One cell. */
export function TableCell({
  label,
  muted = false,
  actions = false,
  optional = false,
  step,
  numeric = false,
  children,
  ...rest
}: TableCellProps) {
  const look = use(TableContext);
  const room = useListRoom();
  if (step !== undefined && room < step) {
    return null;
  }
  const classes = join(
    muted && "table__muted",
    actions && "table__actions",
    optional && "table__optional",
    numeric && "table__number",
  );
  return (
    <td
      className={classes === "" ? undefined : classes}
      data-label={look.stack ? label : undefined}
      {...roles(look, "cell")}
      {...rest}
    >
      {children}
    </td>
  );
}

export interface TableScrollProps {
  /** The table's name; the scroll box is a region named after it ("Applies, table"). */
  title: string;
  children: ReactNode;
}

/**
 * The box around a table that scrolls sideways when its place is narrower than the columns. It is
 * a region of its own named after the table, and while the table is wider than the box, it is in
 * the tab order, so keyboard users can scroll it too (WCAG 2.1.1); its focus ring is the neutral
 * one of every element. A frame or card look stays on an element of the area around it.
 *
 * While it scrolls it is marked `data-overflows`, and the column of row actions stays in view at
 * its end (table.css). That is the fallback: a list gives way by its own container width first.
 */
export function TableScroll({ title, children }: TableScrollProps) {
  const { t } = useI18n();
  const { ref: stopRef, overflows, stop } = useScrollStop({ sideways: true });
  const { ref: roomRef, room } = useMeasuredRoom();
  const ref = useCallback(
    (box: HTMLElement | null) => {
      const ends = [stopRef(box), roomRef(box)];
      return () => {
        for (const end of ends) {
          end?.();
        }
      };
    },
    [stopRef, roomRef],
  );
  return (
    <section
      ref={ref}
      className="table-scroll"
      aria-label={t("common.table.scrollLabel", { title })}
      {...stop}
      data-overflows={overflows ? "" : undefined}
      data-list-room={room || undefined}
    >
      <ListRoomProvider room={room}>{children}</ListRoomProvider>
    </section>
  );
}
