import {
  createContext,
  type HTMLAttributes,
  type ReactNode,
  type TdHTMLAttributes,
  type ThHTMLAttributes,
  use,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useI18n } from "../i18n/i18n";
import { Icon } from "./Icon";
import { STACK_ROLES } from "./stackTable";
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
  className,
  children,
  ...rest
}: TableProps) {
  const look = { stack: stack && !grid };
  return (
    <TableContext value={look}>
      <table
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

/** Which way a column is sorted; `none` for a column that can be sorted but is not. */
export type TableSort = "ascending" | "descending" | "none";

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
  children?: ReactNode;
}

/** A column header (`scope="col"`). Without visible text it needs a visually hidden name. */
export function TableHeader({
  sort,
  onSort,
  actions = false,
  children,
  ...rest
}: TableHeaderProps) {
  const look = use(TableContext);
  const sortable = sort !== undefined && onSort !== undefined;
  return (
    <th
      scope="col"
      className={actions ? "table__actions" : undefined}
      aria-sort={sortable && sort !== "none" ? sort : undefined}
      {...roles(look, "columnheader")}
      {...rest}
    >
      {sortable ? (
        <button type="button" className="table__sort" onClick={onSort}>
          {children}
          {sort === "none" ? null : <Icon name={sort === "descending" ? "arrowDown" : "arrowUp"} />}
        </button>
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
  children?: ReactNode;
}

/** One cell. */
export function TableCell({
  label,
  muted = false,
  actions = false,
  optional = false,
  children,
  ...rest
}: TableCellProps) {
  const look = use(TableContext);
  const classes = join(
    muted && "table__muted",
    actions && "table__actions",
    optional && "table__optional",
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
 */
export function TableScroll({ title, children }: TableScrollProps) {
  const { t } = useI18n();
  const ref = useRef<HTMLElement>(null);
  const [overflows, setOverflows] = useState(false);
  useLayoutEffect(() => {
    const box = ref.current;
    if (box === null || typeof ResizeObserver === "undefined") {
      return;
    }
    const check = () => setOverflows(box.scrollWidth > box.clientWidth + 1);
    const resize = new ResizeObserver(check);
    // The box and what it holds now: a table that replaces its loading state is watched too.
    const watch = () => {
      resize.disconnect();
      resize.observe(box);
      for (const child of box.children) {
        resize.observe(child);
        if (child instanceof HTMLTableElement) {
          stackOnPhones(child);
        }
      }
      check();
    };
    const added = typeof MutationObserver === "undefined" ? undefined : new MutationObserver(watch);
    // Rows that come and go are labelled too.
    added?.observe(box, { childList: true, subtree: true });
    watch();
    return () => {
      resize.disconnect();
      added?.disconnect();
    };
  }, []);
  return (
    <section
      ref={ref}
      className="table-scroll"
      aria-label={t("common.table.scrollLabel", { title })}
      tabIndex={overflows ? 0 : undefined}
    >
      {children}
    </section>
  );
}

/** A table that stacks on its own (a `--stack` class of its area) or keeps its columns. */
const OWN_LAYOUT = /--stack\b/;

/**
 * A list table in a TableScroll stacks on phones like the kit's Table (phone audit D2, table.css):
 * marked `data-stack`, each cell after the first named by its column's header (`data-label`),
 * and the table roles spelled out, since a stacked table loses them in some browsers. A data grid
 * (`data-grid`), a table that stacks by its own rules and a cell that names itself are left as
 * they are; a header without text (the actions) names no cell. Only attributes React does not
 * set are written, so a render keeps them.
 */
export function stackOnPhones(table: HTMLTableElement): void {
  if (table.hasAttribute("data-grid") || OWN_LAYOUT.test(table.className)) {
    return;
  }
  const head = table.tHead?.rows[0];
  if (head === undefined) {
    return;
  }
  const names: string[] = [];
  for (const cell of head.cells) {
    const name = (cell.textContent ?? "").replace(/\s+/g, " ").trim();
    for (let i = 0; i < cell.colSpan; i += 1) names.push(name);
  }
  const set = (element: Element, name: string, value: string) => {
    if (!element.hasAttribute(name)) element.setAttribute(name, value);
  };
  table.setAttribute("data-stack", "");
  set(table, "role", "table");
  for (const group of [table.tHead, ...table.tBodies]) {
    if (group !== null) set(group, "role", "rowgroup");
  }
  for (const row of table.rows) {
    set(row, "role", "row");
    let column = 0;
    for (const cell of row.cells) {
      if (cell.tagName === "TH") {
        set(cell, "role", cell.closest("thead") === null ? "rowheader" : "columnheader");
      } else {
        set(cell, "role", "cell");
        const name = names[column] ?? "";
        if (column > 0 && name !== "" && !cell.hasAttribute("data-label")) {
          cell.setAttribute("data-label", name);
        }
      }
      column += cell.colSpan;
    }
  }
}
