import { type RefObject, useLayoutEffect, useRef, useState } from "react";
import { nextLevel } from "../../components/toolbarSteps";
import { sizeObserver } from "../../lib/quietResizeObserver";

/**
 * What the dashboard's toolbar row drops, in order, when its filters and tools do not fit in one
 * row with their words: first the time range's zone, then the words of Refresh, Share and View
 * (their names stay as labels and tooltips). Level n hides the first n of these.
 */
export const TOOLBAR_FOLDS = [".time-picker__zone-tag", ".dash-toolbar__text"] as const;

export interface FoldMeasure {
  /** The row's inner width. */
  available: number;
  /** The width the row's content takes at the current level, in one row. */
  used: number;
  /** The level the row is at now. */
  current: number;
  /** The width each fold frees; for the hidden ones as measured when they were last shown. */
  widths: readonly number[];
}

/** Laid out widths are fractional; a row this much too wide still reads as one. */
const SLACK_PX = 0.5;

/** The lowest level at which the row fits; the highest when none does (the row then wraps). */
export function foldLevel({ available, used, current, widths }: FoldMeasure): number {
  for (let level = 0; level <= widths.length; level += 1) {
    let needed = used;
    for (let fold = level; fold < current; fold += 1) needed += widths[fold] ?? 0;
    for (let fold = current; fold < level; fold += 1) needed -= widths[fold] ?? 0;
    if (needed <= available + SLACK_PX) {
      return level;
    }
  }
  return widths.length;
}

/** The steps in which tools go into "More": the steps of the time range, then Share. */
const MOVES = 2;

const widthOf = (element: Element) => element.getBoundingClientRect().width;
const gapOf = (element: Element) => Number.parseFloat(getComputedStyle(element).columnGap) || 0;

/** The width of the visible boxes in a flex row, with the gaps between them. */
function rowWidth(row: Element): number {
  const widths = Array.from(row.children)
    .map(widthOf)
    .filter((width) => width > 0);
  return (
    widths.reduce((sum, width) => sum + width, 0) + gapOf(row) * Math.max(0, widths.length - 1)
  );
}

/** What a fold frees while shown: its boxes and the gap each leaves in its control. */
function shownWidth(toolbar: Element, selector: string): number {
  let sum = 0;
  for (const element of toolbar.querySelectorAll(selector)) {
    const width = widthOf(element);
    if (width === 0) continue;
    const parent = element.parentElement;
    const shared = parent !== null && parent.children.length > 1;
    sum += width + (shared ? gapOf(parent) : 0);
  }
  return sum;
}

/**
 * What an observer measures of a row whose controls come and go. A control that is gone is let go
 * at once: the browser would report it with no size. A new one is asked for in the next frame, and
 * the others stay as they are. A chart that takes its new size in its own observer's callback can
 * render a control of this row there; a control asked for in that moment cannot be reported any
 * more in the same frame, which the browser calls a "ResizeObserver loop".
 */
export function observedControls(
  observer: Pick<ResizeObserver, "observe" | "unobserve">,
  controls: () => readonly Element[],
): { dropGone: () => void; addNew: () => void } {
  const observed = new Set<Element>();
  return {
    dropGone: () => {
      const present = new Set(controls());
      for (const element of observed) {
        if (!present.has(element)) {
          observed.delete(element);
          observer.unobserve(element);
        }
      }
    },
    addNew: () => {
      for (const element of controls()) {
        if (!observed.has(element)) {
          observed.add(element);
          observer.observe(element);
        }
      }
    },
  };
}

/**
 * Keeps the toolbar in one row where it can: on a change of its size or of any control in it, it
 * drops only as much of the words (TOOLBAR_FOLDS) as the row needs, and takes them back when there
 * is room. The level is the row's `data-fold`. Off a wide screen (`wide`) the row is
 * a short one of its own (DashboardToolbar.tsx) and stays as it is.
 *
 * Returns what the tools put into "More" when they do not fit in one row even without the words
 * and with the filters on a row of their own: 0 nothing, 1 the steps of the time range, 2 Share
 * too. Only where they can (`intoMore`).
 */
export function useToolbarFold(
  toolbarRef: RefObject<HTMLElement | null>,
  wide: boolean,
  intoMore: boolean,
): number {
  const [moved, setMoved] = useState(0);
  const movedNow = useRef(0);
  // Laid out before the first paint, so the row never shows wrapped on load.
  useLayoutEffect(() => {
    const toolbar = toolbarRef.current;
    if (!wide || toolbar === null || typeof ResizeObserver === "undefined") {
      return;
    }
    const start = toolbar.querySelector(":scope > .dash-toolbar__start");
    const tools = toolbar.querySelector(":scope > .dash-toolbar__tools");
    if (tools === null) {
      return;
    }
    const known: number[] = TOOLBAR_FOLDS.map(() => 0);
    // The width of the tools without their words, at each step of what is in "More".
    const wordless = new Map<number, number>();
    const move = (step: number) => {
      movedNow.current = step;
      setMoved(step);
    };
    let frame = 0;
    const show = (level: number) => {
      if (level === 0) delete toolbar.dataset.fold;
      else toolbar.dataset.fold = String(level);
    };
    const layOut = () => {
      const current = Number(toolbar.dataset.fold ?? 0);
      TOOLBAR_FOLDS.forEach((selector, fold) => {
        if (fold >= current) {
          const width = shownWidth(toolbar, selector);
          // Hidden by the narrow layout as well: keep what was measured when it showed.
          if (width > 0) known[fold] = width;
        }
      });
      const startWidth = start === null ? 0 : widthOf(start);
      const style = getComputedStyle(toolbar);
      const available =
        widthOf(toolbar) -
        (Number.parseFloat(style.paddingInlineStart) || 0) -
        (Number.parseFloat(style.paddingInlineEnd) || 0);
      // With all its tools in the row: what is in "More" comes back before a word does.
      const whole = movedNow.current === 0 ? undefined : wordless.get(0);
      const level = foldLevel({
        available,
        used: startWidth + (startWidth > 0 ? gapOf(toolbar) : 0) + (whole ?? rowWidth(tools)),
        current,
        widths: known,
      });
      show(level);
      if (!intoMore || available <= 0) {
        return;
      }
      // Other controls after a step: the observer of the children lays out again, still before
      // the row is drawn.
      const step =
        level < TOOLBAR_FOLDS.length
          ? 0
          : nextLevel({
              available,
              needed: rowWidth(tools),
              level: movedNow.current,
              last: MOVES,
              known: wordless,
            });
      if (step !== movedNow.current) move(step);
    };
    // Sizes are reported while the page lays out; a level changed then would change the sizes of
    // the row and its controls in the same frame, which the browser reports as a loop (to every
    // observer of them, the row's height variable too). The row lays out in the next frame.
    const later = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        controls.addNew();
        layOut();
      });
    };
    const sizes = sizeObserver(later);
    const controls = observedControls(sizes, () => [
      toolbar,
      ...(start === null ? [] : [start]),
      ...tools.children,
    ]);
    controls.addNew();
    layOut();
    // Controls added or removed (filters that load later, an error under the time range): laid
    // out at once, before the row is drawn again.
    const children = new MutationObserver(() => {
      controls.dropGone();
      layOut();
      later();
    });
    children.observe(tools, { childList: true, subtree: true });
    if (start !== null) children.observe(start, { childList: true, subtree: true });
    return () => {
      cancelAnimationFrame(frame);
      sizes.disconnect();
      children.disconnect();
      delete toolbar.dataset.fold;
      move(0);
    };
  }, [toolbarRef, wide, intoMore]);
  return moved;
}

/** Whether the filters stand on a row of their own, below the tools. */
function isStacked(toolbar: Element): boolean {
  const start = toolbar.querySelector(":scope > .dash-toolbar__start");
  const tools = toolbar.querySelector(":scope > .dash-toolbar__tools");
  if (start === null || tools === null || widthOf(start) === 0) {
    return false;
  }
  return start.getBoundingClientRect().top >= tools.getBoundingClientRect().bottom - 1;
}

/**
 * Keeps the filters where they are when editing begins: the tools of edit mode are narrower, so
 * filters that stood below the tools would jump up beside them, and the whole page with them. As
 * long as the row is as wide as it was, they stay below (`data-stacked`).
 *
 * Returns whether they stand below, so the toolbar has them after the tools in the document too:
 * Tab and screen readers then follow what one sees. Where they stand is up to the styles alone
 * (`order` in toolbar.css), so the order in the document never changes the layout it is read from.
 */
export function useSameRows(
  toolbarRef: RefObject<HTMLElement | null>,
  active: boolean,
  editing: boolean,
): boolean {
  const [below, setBelow] = useState(false);
  const viewed = useRef<{ width: number; stacked: boolean } | null>(null);
  useLayoutEffect(() => {
    const toolbar = toolbarRef.current;
    if (!active || toolbar === null || typeof ResizeObserver === "undefined") {
      return;
    }
    const check = () => {
      const width = widthOf(toolbar);
      if (!editing) {
        viewed.current = { width, stacked: isStacked(toolbar) };
      } else if (viewed.current?.stacked === true && Math.abs(viewed.current.width - width) < 1) {
        toolbar.dataset.stacked = "";
      } else {
        delete toolbar.dataset.stacked;
      }
      setBelow(isStacked(toolbar));
    };
    check();
    let frame = 0;
    const later = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(check);
    };
    // The row, and its two sides: filters that load later, words that fold.
    const observer = sizeObserver(later);
    for (const element of [toolbar, ...toolbar.children]) observer.observe(element);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      delete toolbar.dataset.stacked;
    };
  }, [toolbarRef, active, editing]);
  return active && below;
}

/**
 * The steps of a phone's row (toolbar.css), each on top of the one before: 1 the range's shorter
 * name, 2 no clock, 3 no text beside refresh (its name and the "…" sheet still say what runs),
 * 4 the range in two small lines, 5 no refresh button (the narrowest phones; it is in "…" too).
 */
const PHONE_FOLDS = 5;

/** Whether the time range's text is wider than the room its button leaves it. */
function rangeCut(label: Element): boolean {
  const room = widthOf(label);
  return Array.from(label.children).some((text) => widthOf(text) > room + 0.05);
}

/**
 * Keeps the time range whole in a phone's row, whatever stands beside it: takes the first step of
 * PHONE_FOLDS at which its text has room. The range's button always fills the room the others
 * leave, so the steps never move the row.
 */
export function usePhoneFold(toolbarRef: RefObject<HTMLElement | null>, phone: boolean): void {
  useLayoutEffect(() => {
    const toolbar = toolbarRef.current;
    if (!phone || toolbar === null || typeof ResizeObserver === "undefined") {
      return;
    }
    let frame = 0;
    const layOut = () => {
      const label = toolbar.querySelector(".time-picker__label");
      delete toolbar.dataset.fold;
      for (let fold = 1; fold <= PHONE_FOLDS && label !== null && rangeCut(label); fold += 1) {
        toolbar.dataset.fold = String(fold);
      }
    };
    const later = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        controls.addNew();
        layOut();
      });
    };
    // The row's width, and its buttons' (a font that arrives late changes theirs).
    const sizes = sizeObserver(later);
    const controls = observedControls(sizes, () => [
      toolbar,
      ...toolbar.querySelectorAll("button"),
    ]);
    controls.addNew();
    layOut();
    // Another range, another count beside "Filter", a refresh that runs: laid out before the
    // row is drawn again.
    const texts = new MutationObserver(() => {
      controls.dropGone();
      layOut();
      later();
    });
    texts.observe(toolbar, { childList: true, subtree: true, characterData: true });
    return () => {
      cancelAnimationFrame(frame);
      sizes.disconnect();
      texts.disconnect();
      delete toolbar.dataset.fold;
    };
  }, [toolbarRef, phone]);
}
