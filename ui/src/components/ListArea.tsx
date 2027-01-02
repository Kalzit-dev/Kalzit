import {
  createContext,
  type HTMLAttributes,
  type ReactNode,
  type RefCallback,
  use,
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { sizeObserver } from "../lib/quietResizeObserver";
import { useShown } from "../shell/Held";

/**
 * How a list fills its place (board FullWidth, frame 3). All columns grow together: the name takes
 * two shares of the width, every other column one, a column of controls only what it needs. A list
 * names its columns in three steps: those it always shows, those from 1500 px of its own width on
 * and those from 2600 px on. The list measures itself, not the window and not the page: beside a
 * column of sections (Verwaltung) it has less room than the page.
 *
 * What a step brings is drawn only where it shows, so a phone and a narrow list hold no hidden
 * columns.
 */

/** `name`: two shares of the width; `fit`: only what the controls in it need. */
export type ColumnShare = "name" | "fit";
/** From which step on a column or a fact shows; without one it always does. */
export type ColumnStep = 2 | 3;
/**
 * The room a list has: 0 up to the content width it always had (its columns as wide as their
 * content), 1 where the columns share the width, 2 and 3 where further columns join.
 */
export type ListRoom = 0 | 1 | 2 | 3;

/** The width in rem from which on a list has room 1, 2 (1500 px) and 3 (2600 px). */
export const LIST_STEPS = [72, 93.75, 162.5] as const;

/** The room of a list as wide as `rems`. */
export function listRoom(rems: number): ListRoom {
  return LIST_STEPS.filter((least) => rems >= least).length as ListRoom;
}

const RoomContext = createContext<ListRoom>(0);

/** The room of the list this stands in (`ListArea`, `TableScroll`). */
export function useListRoom(): ListRoom {
  return use(RoomContext);
}

/**
 * Measures the box around a list: `room` before the first paint and again when the box takes
 * another step. The width is the box's own content width, whatever the list in it does. A list
 * that waits hidden (`Held`) is measured in the render that shows it.
 */
export function useMeasuredRoom(): { ref: RefCallback<HTMLElement>; room: ListRoom } {
  const [room, setRoom] = useState<ListRoom>(0);
  const shown = useShown();
  const place = useRef<HTMLElement>(null);
  // The columns of a table in it, in the render that gives them their room.
  useLayoutEffect(() => {
    if (room > 0) {
      for (const table of place.current?.querySelectorAll("table") ?? []) {
        counts.get(table)?.();
      }
    }
  }, [room]);
  const ref = useCallback(
    (box: HTMLElement | null) => {
      place.current = box;
      if (box === null || typeof ResizeObserver === "undefined") {
        return undefined;
      }
      const measure = () => {
        const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
        setRoom(listRoom(box.clientWidth / rem));
      };
      const observer = sizeObserver(measure);
      observer.observe(box);
      // `shown` changes the ref, so the box is taken anew as it shows.
      if (shown || box.clientWidth > 0) {
        measure();
      }
      return () => observer.disconnect();
    },
    [shown],
  );
  return { ref, room };
}

/** Hands the room a box measured on to the list in it (`TableScroll` does it itself). */
export function ListRoomProvider({
  room,
  children,
}: {
  /** The room to hand on. */
  room: ListRoom;
  /** The list that follows it. */
  children: ReactNode;
}) {
  return <RoomContext value={room}>{children}</RoomContext>;
}

interface ListAreaProps extends Omit<HTMLAttributes<HTMLDivElement>, "className"> {
  /** The place's own class; the area has no look. */
  className?: string | undefined;
  /** The list or table, and what stands with it. */
  children: ReactNode;
}

/**
 * The box around a list or table over the whole width, without a look of its own: it tells the
 * list in it how much room there is. A `TableScroll` is one already.
 */
export function ListArea({ className, children, ...rest }: ListAreaProps) {
  const { ref, room } = useMeasuredRoom();
  return (
    <div
      ref={ref}
      className={className === undefined ? "list-area" : `list-area ${className}`}
      data-list-room={room || undefined}
      {...rest}
    >
      <ListRoomProvider room={room}>{children}</ListRoomProvider>
    </div>
  );
}

/**
 * What a list shows only from a step on (`from`), or only until one (`until`: a value under the
 * name that then has a column of its own).
 */
export function ListStep({
  from = 0,
  until,
  children,
}: {
  /** The first step it shows at. */
  from?: 0 | 1 | ColumnStep;
  /** The step from which on it is gone. */
  until?: 1 | ColumnStep;
  /** The cell, fact or line. */
  children: ReactNode;
}) {
  const room = useListRoom();
  return room >= from && (until === undefined || room < until) ? children : null;
}

/**
 * The shares of a header row: the name counts twice, a column of controls half. That half is kept
 * free for it: columns that took the whole width would give way to it by their content, and move
 * when a value comes in later. `controls` is 0 where the table gives that column a width itself.
 */
export function countShares(headers: ArrayLike<HTMLElement>, controls = 0.5): number {
  return Array.from(headers).reduce(
    (sum, { dataset }) =>
      sum + (dataset.share === "fit" ? controls : dataset.share === "name" ? 2 : 1),
    0,
  );
}

/** How the shares of each table are counted anew. */
const counts = new WeakMap<HTMLTableElement, () => void>();

/**
 * The ref of a table whose columns share its width: `<table ref={shareColumns}>` with
 * `data-share` on its headers (the kit's `Table` does it for `shared`). The count follows the
 * header row, as a column may come and go with the room and with what the person may see.
 *
 * In a box without room for columns nothing is written: no rule reads it there, and a value on the
 * table makes the browser work out the style of every row again, in the middle of showing it.
 */
export const shareColumns: RefCallback<HTMLTableElement> = (table) => {
  const head = table?.tHead;
  if (table === null || head === null || head === undefined) {
    return undefined;
  }
  const box = table.closest<HTMLElement>(".list-area, .table-scroll");
  const count = () => {
    if (box !== null && box.dataset.listRoom === undefined) {
      return;
    }
    // A table with fixed columns of its own (`data-columns="own"`) takes only the count.
    table.dataset.columns ??= "";
    const controls = table.dataset.columns === "own" ? 0 : 0.5;
    table.style.setProperty("--columns", String(countShares(head.rows[0]?.cells ?? [], controls)));
  };
  counts.set(table, count);
  count();
  const observer = new MutationObserver(count);
  observer.observe(head, { childList: true, subtree: true });
  return () => {
    counts.delete(table);
    observer.disconnect();
  };
};
