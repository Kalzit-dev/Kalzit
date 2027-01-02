import { flushSync } from "react-dom";

/**
 * Two kinds of size reports, kept apart so that one cannot disturb the other.
 *
 * A chart renders its new size inside the browser's size report (`commitSizes`), so it is never
 * painted at its old one. That render also commits whatever else React has waiting: an answer that
 * arrived, a label's text, the query editor in place of its stand-in. A box that changes its size
 * with it and lies no deeper in the page than the one just reported cannot be reported in the same
 * frame any more, which the browser calls a "ResizeObserver loop".
 *
 * Boxes that nobody has to draw in the same frame are watched by a quiet observer. It lets go of
 * them before such a render and takes them up again in the next frame, which reports each of them
 * once at the size it has then. So no change of theirs is lost, and none can be due too late.
 */
export interface QuietResizeObserver {
  observe: (element: Element) => void;
  unobserve: (element: Element) => void;
  /** For good, for an observer that belongs to one component. */
  stop: () => void;
}

/** What each quiet observer does before a render inside a size report. */
const quiet = new Set<() => void>();

/** `report` must not change the layout itself: it runs inside the browser's size report. */
export function quietResizeObserver(report: ResizeObserverCallback): QuietResizeObserver {
  const observer = new ResizeObserver(report);
  const watched = new Set<Element>();
  let resting = false;
  const rest = () => {
    if (resting || watched.size === 0) {
      return;
    }
    resting = true;
    observer.disconnect();
    requestAnimationFrame(() => {
      resting = false;
      for (const element of watched) {
        observer.observe(element);
      }
    });
  };
  quiet.add(rest);
  return {
    observe(element) {
      watched.add(element);
      if (!resting) {
        observer.observe(element);
      }
    },
    unobserve(element) {
      watched.delete(element);
      observer.unobserve(element);
    },
    stop() {
      quiet.delete(rest);
      watched.clear();
      observer.disconnect();
    },
  };
}

/** Renders `work` at once, inside a size report; the only place that may. */
export function commitSizes(work: () => void): void {
  for (const rest of quiet) {
    rest();
  }
  flushSync(work);
}
