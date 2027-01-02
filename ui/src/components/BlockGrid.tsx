import { type ReactNode, useLayoutEffect, useRef } from "react";
import { usePhone } from "../styles/breakpoints";
import "./blockGrid.css";

/** A block's place, in cells of the grid: 24 columns, rows of `--size-grid-row`, both from 0. */
export interface BlockPlace {
  readonly id: string;
  readonly grid: { readonly x: number; readonly y: number; readonly w: number; readonly h: number };
}

interface BlockGridProps<T extends BlockPlace> {
  /** The blocks, in any order; no two share a cell (`lib/grid`, `compact`). */
  items: readonly T[];
  /** The ids from top to bottom on a phone; blocks it does not name follow in reading order. */
  narrowOrder?: readonly string[] | undefined;
  /** Draws a block, which fills its place: a `StartBlock`. */
  children: (item: T) => ReactNode;
}

/** Top to bottom, left to right: the order of the page for the keyboard and screen readers. */
function readingOrder<T extends BlockPlace>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => a.grid.y - b.grid.y || a.grid.x - b.grid.x);
}

/** The order of the one column on a phone. */
function phoneOrder<T extends BlockPlace>(items: readonly T[], ids: readonly string[]): T[] {
  const placeOf = (item: T) => {
    const at = ids.indexOf(item.id);
    return at === -1 ? ids.length : at;
  };
  return readingOrder(items).sort((a, b) => placeOf(a) - placeOf(b));
}

/**
 * Blocks on the grid of the dashboards: the whole width in 24 columns that grow and shrink with
 * the window, one column on a phone, where each keeps its height. A block's place is known before
 * its content, so nothing on the page moves while the blocks load. The order of the document is
 * the order one reads, on a phone too. It only shows the blocks; moving them comes with the
 * page's own edit mode.
 */
export function BlockGrid<T extends BlockPlace>({
  items,
  narrowOrder = [],
  children,
}: BlockGridProps<T>) {
  const phone = usePhone();
  const shown = phone ? phoneOrder(items, narrowOrder) : readingOrder(items);
  return (
    <div className="block-grid">
      {shown.map((item) => (
        <Cell key={item.id} grid={item.grid}>
          {children(item)}
        </Cell>
      ))}
    </div>
  );
}

/** A place of the grid, set before the first paint. */
function Cell({
  grid: { x, y, w, h },
  children,
}: Pick<BlockPlace, "grid"> & { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const style = ref.current?.style;
    style?.setProperty("--col", String(x + 1));
    style?.setProperty("--row", String(y + 1));
    style?.setProperty("--w", String(w));
    style?.setProperty("--h", String(h));
  }, [x, y, w, h]);
  return (
    <div ref={ref} className="block-grid__cell">
      {children}
    </div>
  );
}
