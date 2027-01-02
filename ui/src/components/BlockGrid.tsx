import type { CSSProperties, ReactNode } from "react";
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
        <div key={item.id} className="block-grid__cell" style={placeStyle(item)}>
          {children(item)}
        </div>
      ))}
    </div>
  );
}

function placeStyle({ grid }: BlockPlace): CSSProperties {
  return {
    "--col": grid.x + 1,
    "--row": grid.y + 1,
    "--w": grid.w,
    "--h": grid.h,
  } as CSSProperties;
}
