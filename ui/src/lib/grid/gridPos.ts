/** Columns of the grid a dashboard and the Start page are laid out on. */
export const GRID_COLUMNS = 24;
export const MIN_PANEL_WIDTH = 2;
export const MIN_PANEL_HEIGHT = 2;
/** The server's limits on a panel's height and row (docs/api/settings-dashboards.md). */
export const MAX_PANEL_HEIGHT = 200;
export const MAX_GRID_Y = 10_000;

/** A place on the grid, in cells. */
export interface GridPos {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A size on the grid, in cells. */
export interface GridSize {
  readonly w: number;
  readonly h: number;
}

/** The smallest size of an item that names none of its own: every panel of a dashboard. */
export const MIN_PANEL_SIZE: GridSize = { w: MIN_PANEL_WIDTH, h: MIN_PANEL_HEIGHT };

/** An item's own minimum inside the grid's limits: never below a panel's, never above the grid. */
function leastSize(min: GridSize): GridSize {
  return {
    w: Math.min(Math.max(min.w, MIN_PANEL_WIDTH), GRID_COLUMNS),
    h: Math.min(Math.max(min.h, MIN_PANEL_HEIGHT), MAX_PANEL_HEIGHT),
  };
}

export function overlaps(a: GridPos, b: GridPos): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

/**
 * Keeps a position inside the server's limits: 24 columns, h 2 to 200, y up to 10,000. An item
 * with a minimum size of its own is never smaller than that.
 */
export function clampGrid(grid: GridPos, min: GridSize = MIN_PANEL_SIZE): GridPos {
  const least = leastSize(min);
  const w = Math.min(Math.max(grid.w, least.w), GRID_COLUMNS);
  const h = Math.min(Math.max(grid.h, least.h), MAX_PANEL_HEIGHT);
  return {
    x: Math.min(Math.max(grid.x, 0), GRID_COLUMNS - w),
    y: Math.min(Math.max(grid.y, 0), MAX_GRID_Y),
    w,
    h,
  };
}

/**
 * A new size at the item's own place: the top-left corner stays and the width ends at the last
 * column. Only a corner too far right for the minimum width moves left. Height and width keep
 * the server's limits.
 */
export function clampSize(grid: GridPos, min: GridSize = MIN_PANEL_SIZE): GridPos {
  const least = leastSize(min);
  const x = Math.min(Math.max(grid.x, 0), GRID_COLUMNS - least.w);
  return {
    x,
    y: Math.min(Math.max(grid.y, 0), MAX_GRID_Y),
    w: Math.min(Math.max(grid.w, least.w), GRID_COLUMNS - x),
    h: Math.min(Math.max(grid.h, least.h), MAX_PANEL_HEIGHT),
  };
}
