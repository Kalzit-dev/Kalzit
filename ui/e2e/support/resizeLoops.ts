/**
 * Charts measure their box in a ResizeObserver callback and render in it (useElementSize). A
 * render that changes the size again makes the browser report "ResizeObserver loop ..." as an
 * error event on the window, which no console listener sees; this turns it into a console error,
 * so the guard fails the test.
 *
 * The browser's message names no element, so every observer's deliveries are kept (the last
 * {@link RECENT_DELIVERIES}, element and size) and added to the error: a loop seen once in a
 * long run still says which boxes were being measured when it happened. With them stand the boxes
 * the browser could not report: observed ones whose size is not the one delivered last.
 *
 * It runs as an init script in the page (`addInitScript`), so everything it uses is inside it.
 */
export function reportResizeLoops(): void {
  const keep = 8;
  const recent: string[] = [];
  const name = (element: Element): string => {
    const id = element.id === "" ? "" : `#${element.id}`;
    const classes = Array.from(element.classList)
      .slice(0, 3)
      .map((c) => `.${c}`)
      .join("");
    return `${element.tagName.toLowerCase()}${id}${classes}`;
  };
  // Every observer's boxes, each with the size delivered last (none before the first delivery).
  const watched = new Map<ResizeObserver, Map<Element, { width: number; height: number }>>();
  const contentBox = (element: Element) => {
    const style = getComputedStyle(element);
    const { width, height } = element.getBoundingClientRect();
    const less = (...parts: string[]) =>
      parts.reduce((sum, part) => sum + (Number.parseFloat(part) || 0), 0);
    return {
      width:
        width -
        less(style.paddingLeft, style.paddingRight, style.borderLeftWidth, style.borderRightWidth),
      height:
        height -
        less(style.paddingTop, style.paddingBottom, style.borderTopWidth, style.borderBottomWidth),
    };
  };
  const undelivered = (): string[] => {
    const found: string[] = [];
    for (const boxes of watched.values()) {
      for (const [element, last] of boxes) {
        // The browser owes no report for what it does not lay out (`content-visibility: auto`).
        const laidOut = element.checkVisibility?.({ contentVisibilityAuto: true }) ?? true;
        if (!element.isConnected || !laidOut) continue;
        const now = contentBox(element);
        if (Math.abs(now.width - last.width) < 0.5 && Math.abs(now.height - last.height) < 0.5) {
          continue;
        }
        const size = (box: { width: number; height: number }) =>
          `${Math.round(box.width)}x${Math.round(box.height)}`;
        found.push(`${name(element)} ${size(last)} -> ${size(now)}`);
      }
    }
    return found.slice(0, keep);
  };
  const Native = window.ResizeObserver;
  if (typeof Native === "function") {
    window.ResizeObserver = class extends Native {
      constructor(callback: ResizeObserverCallback) {
        super((entries, observer) => {
          for (const entry of entries) {
            const { width, height } = entry.contentRect;
            const boxes = watched.get(observer);
            if (boxes?.has(entry.target)) boxes.set(entry.target, { width, height });
            recent.push(`${name(entry.target)} ${Math.round(width)}x${Math.round(height)}`);
          }
          recent.splice(0, Math.max(0, recent.length - keep));
          callback(entries, observer);
        });
      }
      override observe(target: Element, options?: ResizeObserverOptions): void {
        const boxes = watched.get(this) ?? new Map();
        boxes.set(target, { width: 0, height: 0 });
        watched.set(this, boxes);
        super.observe(target, options);
      }
      override unobserve(target: Element): void {
        watched.get(this)?.delete(target);
        super.unobserve(target);
      }
      override disconnect(): void {
        watched.delete(this);
        super.disconnect();
      }
    };
  }
  window.addEventListener("error", (event) => {
    if (typeof event.message === "string" && event.message.includes("ResizeObserver loop")) {
      const left = undelivered();
      const last =
        (recent.length === 0 ? "" : ` (last deliveries: ${recent.join("; ")})`) +
        (left.length === 0 ? "" : ` (not delivered: ${left.join("; ")})`);
      // biome-ignore lint/suspicious/noConsole: the guard fails the test on console errors.
      console.error(`uncaught: ${event.message}${last}`);
    }
  });
}

/** How many deliveries the error names (the constant inside the script, for the tests). */
export const RECENT_DELIVERIES = 8;
