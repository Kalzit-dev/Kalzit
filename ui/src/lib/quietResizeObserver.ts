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
 *
 * What arrives on the page with such a render and is measured from then on has the same trouble: its
 * first report would be due in the frame's round that is under way. So every other observer is a
 * `sizeObserver`, which takes such a box up in the next frame.
 */
export interface QuietResizeObserver {
  observe: (element: Element) => void;
  unobserve: (element: Element) => void;
  /** For good, for an observer that belongs to one component. */
  stop: () => void;
}

/** What waits for the next frame, from a render inside a size report until then; otherwise null. */
let waiting: (() => void)[] | null = null;

/** The sizes are being reported until the next frame, also in what the render sets off. */
function reporting(): (() => void)[] {
  if (waiting !== null) {
    return waiting;
  }
  const list: (() => void)[] = [];
  waiting = list;
  requestAnimationFrame(() => {
    waiting = null;
    for (const run of list) {
      run();
    }
  });
  return list;
}

/**
 * A ResizeObserver for everything in the app. It observes at once, except for a box it is given
 * while a chart renders inside a size report: that one it observes from the next frame on, which
 * reports it at the size it has then. Whoever needs a size before that measures it, as the first
 * report of any observer comes after the layout too.
 */
export function sizeObserver(
  report: ResizeObserverCallback,
): Pick<ResizeObserver, "observe" | "unobserve" | "disconnect"> {
  const observer = new ResizeObserver(report);
  const late = new Set<Element>();
  return {
    observe(element) {
      if (waiting === null) {
        observer.observe(element);
        return;
      }
      if (late.size === 0) {
        waiting.push(() => {
          for (const one of late) {
            observer.observe(one);
          }
          late.clear();
        });
      }
      late.add(element);
    },
    unobserve(element) {
      late.delete(element);
      observer.unobserve(element);
    },
    disconnect() {
      late.clear();
      observer.disconnect();
    },
  };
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
    reporting().push(() => {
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
  reporting();
  for (const rest of quiet) {
    rest();
  }
  flushSync(work);
}
