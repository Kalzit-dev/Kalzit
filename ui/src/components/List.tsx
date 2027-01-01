import {
  type FocusEvent,
  type HTMLAttributes,
  type KeyboardEvent,
  type LiHTMLAttributes,
  type ReactNode,
  type Ref,
  useState,
} from "react";
import { CutText } from "./CutText";
import { Icon } from "./Icon";
import { type ColumnStep, type ListRoom, useListRoom } from "./ListArea";
import { useEllipsisTitle } from "./useEllipsisTitle";

const FIELD = /^(INPUT|SELECT|TEXTAREA)$/;

/**
 * Arrow-key navigation for a list of rows (roving tab index): one row is in the tab order, Up and
 * Down move between rows, Home and End jump. The controls inside a row stay reachable with Tab;
 * keys typed into a field are left to the field. Spread `listProps` on the `List` and
 * `rowProps(index)` on each `Row`.
 */
export function useRowKeys(count: number) {
  const [active, setActive] = useState(0);
  const current = Math.max(0, Math.min(active, count - 1));

  function onKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
      return;
    }
    const target = event.target as HTMLElement;
    if (FIELD.test(target.tagName)) {
      return;
    }
    const rows = Array.from(event.currentTarget.querySelectorAll<HTMLElement>("[data-row]"));
    const row = target.closest<HTMLElement>("[data-row]");
    const index = row === null ? -1 : rows.indexOf(row);
    let next: HTMLElement | undefined;
    if (event.key === "Home") {
      next = rows[0];
    } else if (event.key === "End") {
      next = rows.at(-1);
    } else if (event.key === "ArrowDown") {
      next = rows[Math.min(index + 1, rows.length - 1)];
    } else {
      next = rows[Math.max(index - 1, 0)];
    }
    if (next !== undefined) {
      event.preventDefault();
      next.focus();
    }
  }

  return {
    listProps: { onKeyDown },
    rowProps: (index: number) => ({
      "data-row": "",
      tabIndex: index === current ? 0 : -1,
      onFocus: (event: FocusEvent<HTMLElement>) => {
        if (event.target === event.currentTarget) {
          setActive(index);
        }
      },
    }),
  };
}

interface ListProps extends Omit<HTMLAttributes<HTMLUListElement>, "className"> {
  /** The list's accessible name, when no heading right before it names it. */
  label?: string | undefined;
  /** Inside a card, which draws the frame: no frame of its own. */
  flush?: boolean;
  /**
   * A list over the whole width, in a `ListArea`: from 72rem of its width on, the title, `meta`,
   * every fact and `detail` stand in columns, the title with two shares, and facts with a `step`
   * join. Every row names the same facts in the same order, `null` for one it does not have.
   */
  columns?: boolean;
  className?: string | undefined;
  ref?: Ref<HTMLUListElement>;
  children: ReactNode;
}

/** A framed list of rows that sit flush against each other, divided by a line. */
export function List({
  label,
  flush = false,
  columns = false,
  className,
  ref,
  children,
  ...rest
}: ListProps) {
  const room = useListRoom();
  const classes = [
    "list",
    flush ? "list--flush" : null,
    columns && room > 0 ? "list--columns" : null,
    className ?? null,
  ]
    .filter((part) => part !== null)
    .join(" ");
  return (
    <ul ref={ref} className={classes} aria-label={label} {...rest}>
      {children}
    </ul>
  );
}

/** One fact of a row (`facts`): its words, or with more to it. */
export type RowFact =
  | string
  | {
      /** The words, also where `node` draws them. */
      text: string;
      /** The words as an element of their own (a `<time>`). */
      node?: ReactNode | undefined;
      /** One that should not be missed (no second factor): in the text's colour and weight. */
      strong?: boolean | undefined;
      /** An address or another long word: two shares where the facts stand in columns. */
      wide?: boolean | undefined;
      /**
       * Only where the facts stand in columns (`List columns`): from 72rem (1), 1500 px (2) or
       * 2600 px (3) of the list's width on.
       */
      step?: 1 | ColumnStep | undefined;
    };

/**
 * What stands at one place of a row: a fact, several that share a column, or `null` for a fact the
 * row does not have, whose column stays empty.
 */
export type RowFactPlace = RowFact | readonly RowFact[] | null;

export interface RowProps extends Omit<LiHTMLAttributes<HTMLLIElement>, "className" | "title"> {
  /** The record's name. */
  title?: ReactNode;
  /** The element of the title: a heading where rows are the sections of a card. */
  titleAs?: "span" | "h3" | "h4";
  /** A quieter line under the title (a role, a date, a description). */
  meta?: ReactNode;
  /**
   * Several short facts in place of `meta`, the ones that matter first: a line breaks only between
   * two of them, and an `entry` on a phone shows one line.
   */
  facts?: readonly RowFactPlace[];
  /** A quiet fact in a column of its own, after the title (a count, a date). */
  detail?: ReactNode;
  /** An icon or picture before the title. */
  leading?: ReactNode;
  /** Buttons and badges at the row's end. */
  actions?: ReactNode;
  /**
   * `comfortable` for settings and account rows with a description; `compact` (default) for
   * records as in the tables.
   */
  density?: "compact" | "comfortable";
  /**
   * The row is a link or a button as a whole: it takes the hover tint. A record whose own
   * controls do the work is not interactive.
   */
  interactive?: boolean;
  /**
   * A record that opens on its own page or in a drawer, compact on a phone: the title and one
   * line of `meta` or `facts` (cut there; the record itself says everything), the actions beside
   * them, at best one "…" menu, and the link or button in the title answers the whole row; other
   * links and controls in the row keep their own place.
   * From a tablet's width on it is a row like any other.
   */
  entry?: boolean;
  /**
   * What a record holds that is read only now and then (ids, raw values): the row itself opens it
   * underneath, as the browser's own `<details>`, with a chevron at its end. Such a row has no
   * other controls (`actions`, links in its title).
   */
  more?: ReactNode;
  /** Reached through a search or a link: a quiet tint for a moment, never a frame. */
  found?: boolean;
  className?: string | undefined;
  ref?: Ref<HTMLLIElement>;
  /** Further content between the title and the actions (a second column of details). */
  children?: ReactNode;
}

/** The facts that show in this room, each with its place in the whole run (0 has no dot). */
function factPlaces(facts: readonly RowFactPlace[], room: ListRoom) {
  let count = 0;
  return facts.flatMap((fact, index) => {
    const group = fact === null || Array.isArray(fact);
    const all = (fact === null ? [] : group ? fact : [fact]) as readonly RowFact[];
    const parts = all
      .map((part) => (typeof part === "string" ? { text: part } : part))
      .filter((part) => part.step === undefined || part.step <= room)
      .map((part) => ({ ...part, place: count++ }));
    // A fact of a later step takes no column before it; one the row does not have keeps its own.
    return parts.length === 0 && !group ? [] : [{ key: `${index}`, group, parts }];
  });
}

/**
 * The facts of a row in one quiet run with a dot between them. A line breaks only between two
 * facts, and the dot stands with the fact after it: at the start of a line it lies in the part
 * the run hides, so no line ends or starts with one.
 */
function RowFacts({ facts }: { facts: readonly RowFactPlace[] }) {
  // Two facts may say the same (the audit log): the place in the row tells them apart.
  const room = useListRoom();
  const places = factPlaces(facts, room);
  const cut = useEllipsisTitle<HTMLSpanElement>(
    places.flatMap((place) => place.parts.map((part) => part.text)).join(" · "),
  );
  return (
    <span className="list__meta list__facts" title={cut.title}>
      <span ref={cut.ref} className="list__facts-run">
        {places.map(({ key, group, parts }) => {
          const drawn = parts.map((part) => (
            <span
              key={part.place}
              className={[
                "list__fact",
                part.strong === true ? "list__fact--strong" : null,
                part.wide === true ? "list__fact--wide" : null,
              ]
                .filter((name) => name !== null)
                .join(" ")}
            >
              {part.place === 0 ? null : <span className="list__dot">{" · "}</span>}
              {part.node ?? part.text}
            </span>
          ));
          return group ? (
            <span key={key} className="list__fact-group">
              {drawn}
            </span>
          ) : (
            drawn
          );
        })}
      </span>
    </span>
  );
}

/** One row of a `List`: leading icon, title and meta, further detail, actions at the end. */
export function Row({
  title,
  titleAs: Title = "span",
  meta,
  facts,
  detail,
  leading,
  actions,
  density = "compact",
  interactive = false,
  entry = false,
  more,
  found = false,
  className,
  ref,
  children,
  ...rest
}: RowProps) {
  const unfolds = more !== undefined && more !== null;
  const classes = [
    "list__row",
    unfolds ? "list__row--unfolds" : null,
    density === "comfortable" ? "list__row--comfortable" : null,
    interactive ? "list__row--interactive" : null,
    entry ? "list__row--entry" : null,
    found ? "list__row--found" : null,
    className ?? null,
  ]
    .filter((part) => part !== null)
    .join(" ");
  const hasMain = title !== undefined || meta !== undefined || facts !== undefined;
  const content = (
    <>
      {leading === undefined ? null : <span className="list__leading">{leading}</span>}
      {hasMain ? (
        <div className="list__main">
          {title === undefined ? null : <Title className="list__title">{title}</Title>}
          {meta === undefined || meta === null ? null : entry && typeof meta === "string" ? (
            <CutText className="list__meta" text={meta} />
          ) : (
            <span className="list__meta">{meta}</span>
          )}
          {facts === undefined ? null : <RowFacts facts={facts} />}
        </div>
      ) : null}
      {detail === undefined || detail === null ? null : (
        <span className="list__meta">{detail}</span>
      )}
      {children}
      {actions === undefined || actions === null ? null : (
        <div className="list__actions" data-layout="row">
          {actions}
        </div>
      )}
    </>
  );
  return (
    <li ref={ref} className={classes} {...rest}>
      {unfolds ? (
        <details className="list__fold">
          <summary className="list__summary">
            {content}
            <Icon name="chevron" className="list__chevron" />
          </summary>
          <div className="list__more">{more}</div>
        </details>
      ) : (
        content
      )}
    </li>
  );
}
