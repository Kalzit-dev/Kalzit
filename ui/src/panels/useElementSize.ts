import { type RefObject, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { rootRem } from "./measure";

export interface Size {
  width: number;
  height: number;
}

/** A measured box, with the root font size (px per rem) read when it was measured. */
export interface ElementSize extends Size {
  rem: number;
}

/** Used until the first measurement, and where there is no layout (tests without a browser). */
export const FALLBACK_SIZE: Size = { width: 640, height: 220 };

/** The root font size until the first measurement: the browsers' default. */
const FALLBACK_REM = 16;

/**
 * Takes a measured box and hands back how to show it, or null when the hook already shows that
 * size.
 */
type Measure = (width: number, height: number, rem: number) => (() => void) | null;

/**
 * Sizes are whole pixels, rounded down, except for a box a few layout units (1/64 px each) short
 * of a whole pixel, which counts as that pixel. Chrome sizes the tracks of the dashboard grid in
 * layout units and hands the remainder to other columns as the drag placeholder moves, so a
 * panel's box goes from 256 to 255.984 px and back on every cell the placeholder passes; rounded
 * down plainly, each of those redrew the charts of the whole column during the drag (long tasks
 * of 35 to 60 ms at 4x CPU throttling).
 */
const SUBPIXEL = 0.05;

function whole(value: number): number {
  return Math.floor(value + SUBPIXEL);
}

/**
 * An element's content box in layout, as a ResizeObserver reports it: without its padding, border
 * and scroll bar. Read right after a commit, where the first drawing needs the size before any
 * report.
 */
function contentBox(element: HTMLElement): Size {
  const rect = element.getBoundingClientRect();
  const style = getComputedStyle(element);
  const px = (value: string) => Number.parseFloat(value) || 0;
  return {
    width:
      rect.width -
      (element.offsetWidth - element.clientWidth) -
      px(style.paddingLeft) -
      px(style.paddingRight),
    height:
      rect.height -
      (element.offsetHeight - element.clientHeight) -
      px(style.paddingTop) -
      px(style.paddingBottom),
  };
}

// Handlers per element: two hooks may measure the same element; it stays observed until the
// last of them is gone.
const measures = new Map<Element, Set<Measure>>();

/** Renders these boxes' sizes together: a dashboard with many charts once, not once per chart. */
function commit(boxes: Map<Element, ElementSize>): void {
  const changes: (() => void)[] = [];
  for (const [element, box] of boxes) {
    for (const measure of measures.get(element) ?? []) {
      const change = measure(whole(box.width), whole(box.height), box.rem);
      if (change !== null) {
        changes.push(change);
      }
    }
  }
  boxes.clear();
  // Only a size that changed renders: flushSync also commits whatever React still has waiting.
  if (changes.length === 0) {
    return;
  }
  flushSync(() => {
    for (const change of changes) {
      change();
    }
  });
}

/**
 * One observer for every measured element, created on first use. Its callback only notes the
 * sizes; they render at the start of the next frame, before that frame is laid out. A render
 * inside the callback commits everything React has waiting as well (a variable that just loaded,
 * whose label then widens the dashboard's toolbar), and the browser cannot deliver such a size
 * in the same frame any more: "ResizeObserver loop completed with undelivered notifications".
 */
let shared: ResizeObserver | null = null;
const reported = new Map<Element, ElementSize>();
let commitAsked = false;

function observer(): ResizeObserver {
  shared ??= new ResizeObserver((entries) => {
    // Read here, between layout and paint, where styles are up to date and reading costs
    // nothing; read during a render it would restyle the page at once, after a drop the whole
    // dashboard in one long task. A new root font size (another density) resizes the boxes, so
    // it arrives here too.
    const rem = rootRem();
    for (const { target, contentRect } of entries) {
      reported.set(target, { width: contentRect.width, height: contentRect.height, rem });
    }
    if (commitAsked) {
      return;
    }
    commitAsked = true;
    requestAnimationFrame(() => {
      commitAsked = false;
      commit(reported);
    });
  });
  return shared;
}

/**
 * Boxes measured for the first time in this turn. The page may still move them before it is
 * painted (the dashboard grid places its panels in layout effects of its own, after the charts
 * inside them measured), so they are measured once more when the turn's commits are done: a chart
 * is not shown at a size it had only on the way.
 */
const mounted = new Set<HTMLElement>();

function measureAgain(element: HTMLElement): void {
  if (mounted.size === 0) {
    queueMicrotask(() => {
      const rem = rootRem();
      const boxes = new Map<Element, ElementSize>();
      for (const one of mounted) {
        if (measures.has(one)) boxes.set(one, { ...contentBox(one), rem });
      }
      mounted.clear();
      commit(boxes);
    });
  }
  mounted.add(element);
}

/** Stops measuring an element for one hook; the element stays observed while others measure it. */
function release(element: Element, measure: Measure): void {
  const handlers = measures.get(element);
  if (handlers === undefined) {
    return;
  }
  handlers.delete(measure);
  if (handlers.size === 0) {
    measures.delete(element);
    reported.delete(element);
    shared?.unobserve(element);
  }
}

/**
 * The element's content size, kept current with a ResizeObserver. The first size is there before
 * the browser paints; a later one renders with the next frame, so a chart follows a panel or a
 * window that is resized one frame behind and never causes a loop of size reports.
 *
 * The element is looked up after every commit, not only on mount: a chart's box often appears
 * later than the hook (inside a render prop, or once the first rows arrive after an empty
 * state), and a box measured only on mount would keep the fallback size for good.
 */
export function useElementSize(ref: RefObject<HTMLElement | null>): ElementSize {
  const [size, setSize] = useState<ElementSize>({ ...FALLBACK_SIZE, rem: FALLBACK_REM });
  // The size last handed to React (only `measure` sets it), so the observer can tell a report
  // of the same size apart without asking React.
  const shown = useRef(size);
  const observed = useRef<{ element: Element; measure: Measure } | null>(null);
  useLayoutEffect(() => {
    const element = ref.current;
    const current = observed.current;
    if (current?.element === element) {
      return;
    }
    if (current !== null) {
      release(current.element, current.measure);
      observed.current = null;
    }
    if (element === null || typeof ResizeObserver === "undefined") {
      return;
    }
    // Each side on its own: a box without height yet (its layout still settling) must not keep
    // a stale width, or a chart stays 640 px wide on a 360 px screen.
    const measure: Measure = (width, height, rem) => {
      const last = shown.current;
      const next = {
        width: width > 0 ? width : last.width,
        height: height > 0 ? height : last.height,
        rem,
      };
      if (next.width === last.width && next.height === last.height && next.rem === last.rem) {
        return null;
      }
      return () => {
        shown.current = next;
        setSize(next);
      };
    };
    // The box's layout is current after this read, so the root font size costs nothing more.
    const box = contentBox(element);
    measure(whole(box.width), whole(box.height), rootRem())?.();
    const resize = observer();
    let handlers = measures.get(element);
    if (handlers === undefined) {
      handlers = new Set();
      measures.set(element, handlers);
      resize.observe(element);
    }
    handlers.add(measure);
    measureAgain(element);
    observed.current = { element, measure };
  });
  useLayoutEffect(
    () => () => {
      const current = observed.current;
      if (current !== null) {
        release(current.element, current.measure);
        observed.current = null;
      }
    },
    [],
  );
  return size;
}
