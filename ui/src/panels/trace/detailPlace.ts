import { readPreference, writePreference } from "../../lib/storage";

/**
 * Where the detail of a span opens in Explore (board Explore091, frames 8 and 14, D10): beside
 * the waterfall with room for both, else below it, on a phone as a sheet from the bottom. Never
 * over the bars.
 */
export type DetailPlace = "beside" | "below" | "sheet";

/** The least width of the trace, in rem, with room for the detail beside it. */
const BESIDE_FROM = 44;

export function detailPlace(width: number, rem: number, phone: boolean): DetailPlace {
  if (phone) {
    return "sheet";
  }
  return width >= BESIDE_FROM * rem ? "beside" : "below";
}

/** The detail's part of the trace, in percent, until someone moves the line between them. */
const DEFAULT_SHARE = 40;
const MAX_SHARE = 60;
/** In rem: the least width beside the waterfall (four tabs in one line) and height below it. */
const LEAST = { beside: 22, below: 10 } as const;
/** The least height of the waterfall above the detail, in rem (--size-trace-body-least). */
const LEAST_WATERFALL = 9;
/** The line between them, in rem (--size-splitter). */
const LINE = 0.75;

/**
 * The detail's size and its bounds in px, for a trace that is `size` px wide or high, and the
 * room that the two parts share beside the line. Below, the waterfall keeps its least height.
 */
export function detailBounds(place: "beside" | "below", share: number, size: number, rem: number) {
  const room = Math.max(size - LINE * rem, 1);
  const min = Math.round(LEAST[place] * rem);
  const most = (room * MAX_SHARE) / 100;
  const free = place === "below" ? Math.min(most, room - LEAST_WATERFALL * rem) : most;
  const max = Math.max(min, Math.round(free));
  const value = Math.min(Math.max(Math.round((room * share) / 100), min), max);
  return { min, max, value, room };
}

export interface DetailShares {
  beside: number;
  below: number;
}

/** Beside and below are remembered apart: a good width says nothing about a height. */
const key = (place: "beside" | "below", userId: string) =>
  `kalzit.traces.detail.${place}.${userId}`;

/** The parts a person chose; the usual ones for nobody (a dashboard's panel has no line). */
export function readShares(userId: string | undefined): DetailShares {
  const read = (place: "beside" | "below") => {
    const stored =
      userId === undefined ? 0 : Number.parseFloat(readPreference(key(place, userId)) ?? "");
    return stored > 0 && stored <= MAX_SHARE ? stored : DEFAULT_SHARE;
  };
  return { beside: read("beside"), below: read("below") };
}

export function writeShare(place: "beside" | "below", userId: string, share: number): void {
  writePreference(key(place, userId), share.toFixed(1));
}

/**
 * Scrolls the boxes around the waterfall until one of its rows stands above `limit` (px from the
 * window's top), the upper edge of the sheet that opened over the page. The waterfall itself is
 * left alone: its rows would go out of sight above it. The row has to be in its visible part.
 */
export function revealAbove(row: HTMLElement, waterfall: HTMLElement, limit: number): void {
  for (let box = waterfall.parentElement; box !== null; box = box.parentElement) {
    const over = row.getBoundingClientRect().bottom - limit;
    if (over <= 0) {
      return;
    }
    const scrolls =
      box === document.scrollingElement || /auto|scroll/.test(getComputedStyle(box).overflowY);
    if (scrolls) {
      box.scrollTop += over;
    }
  }
}
