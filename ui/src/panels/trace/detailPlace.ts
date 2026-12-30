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
/** The least width beside the waterfall and the least height below it, in rem. */
const LEAST = { beside: 20, below: 10 } as const;

/** The detail's size and its bounds in px, for a trace that is `size` px wide or high. */
export function detailBounds(place: "beside" | "below", share: number, size: number, rem: number) {
  const min = Math.round(LEAST[place] * rem);
  const max = Math.max(min, Math.round((size * MAX_SHARE) / 100));
  const value = Math.min(Math.max(Math.round((size * share) / 100), min), max);
  return { min, max, value };
}

/** Beside and below are remembered apart: a good width says nothing about a height. */
const key = (place: "beside" | "below", userId: string) =>
  `kalzit.traces.detail.${place}.${userId}`;

export function readShare(place: "beside" | "below", userId: string): number {
  const stored = Number.parseFloat(readPreference(key(place, userId)) ?? "");
  return stored > 0 && stored <= MAX_SHARE ? stored : DEFAULT_SHARE;
}

export function writeShare(place: "beside" | "below", userId: string, share: number): void {
  writePreference(key(place, userId), share.toFixed(1));
}

/**
 * Scrolls everything around a row until it stands above `limit` (px from the window's top), the
 * upper edge of the sheet that opened over the page.
 */
export function revealAbove(row: HTMLElement, limit: number): void {
  for (let box = row.parentElement; box !== null; box = box.parentElement) {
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
