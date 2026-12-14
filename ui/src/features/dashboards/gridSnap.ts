import { useSyncExternalStore } from "react";
import { readPreference, writePreference } from "../../lib/storage";
import { MIN_PANEL_HEIGHT, MIN_PANEL_WIDTH } from "./model";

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

/**
 * The size in px a freely resized card shows: it follows the pointer, but never below the
 * panel's real minimum size (a cell count), so it does not look smaller than it will land.
 */
export function freeResizeSize(
  start: { width: number; height: number; cells: { w: number; h: number } },
  dxPx: number,
  dyPx: number,
  cell: { width: number; height: number },
): { width: number; height: number } {
  return {
    width: Math.max(
      start.width + (MIN_PANEL_WIDTH - start.cells.w) * cell.width,
      start.width + dxPx,
    ),
    height: Math.max(
      start.height + (MIN_PANEL_HEIGHT - start.cells.h) * cell.height,
      start.height + dyPx,
    ),
  };
}

/**
 * After a drag in which Alt inverted snapping: swallows that Alt's release, which Firefox on
 * Windows would take for a click on its menu bar. Gone after the first Alt release or a second.
 */
export function swallowAltRelease(): void {
  const onUp = (event: KeyboardEvent) => {
    if (event.key === "Alt") {
      event.preventDefault();
      done();
    }
  };
  const timer = window.setTimeout(() => done(), 1000);
  function done() {
    window.clearTimeout(timer);
    window.removeEventListener("keyup", onUp, { capture: true });
  }
  window.addEventListener("keyup", onUp, { capture: true });
}
