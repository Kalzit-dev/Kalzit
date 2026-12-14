import { useSyncExternalStore } from "react";
import { readPreference, writePreference } from "../../lib/storage";

/**
 * Whether moving and resizing panels snaps to the grid. A view preference of this browser, not
 * part of the dashboard: on by default, remembered as "off" only.
 */
export const SNAP_KEY = "kalzit.dashboardSnap";

const listeners = new Set<() => void>();

export function readSnap(): boolean {
  return readPreference(SNAP_KEY) !== "off";
}

export function writeSnap(on: boolean): void {
  writePreference(SNAP_KEY, on ? "on" : "off");
  for (const listener of listeners) listener();
}

/** The snapping setting, and a way to change it; every user of it follows a change. */
export function useGridSnap(): [boolean, (on: boolean) => void] {
  const on = useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    readSnap,
    () => true,
  );
  return [on, writeSnap];
}

/**
 * Whole cells a pointer offset of `dxPx` and `dyPx` moves by. Snapping pulls to the nearest cell
 * (half a cell is enough); without it the layout follows only after a whole cell of travel, so
 * the pointer is never pulled towards a line. Holding Alt turns the setting around for one drag.
 */
export function dragCells(
  dxPx: number,
  dyPx: number,
  cell: { width: number; height: number },
  snap: boolean,
  invert: boolean,
): { dx: number; dy: number } {
  const round = snap !== invert ? Math.round : Math.trunc;
  // `+ 0` turns a negative zero into zero.
  return { dx: round(dxPx / cell.width) + 0, dy: round(dyPx / cell.height) + 0 };
}
