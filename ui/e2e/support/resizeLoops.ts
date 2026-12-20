/**
 * Charts measure their box in a ResizeObserver callback and render in it (useElementSize). A
 * render that changes the size again makes the browser report "ResizeObserver loop ..." as an
 * error event on the window, which no console listener sees; this turns it into a console error,
 * so the guard fails the test.
 *
 * The browser's message names no element, so every observer's deliveries are kept (the last
 * {@link RECENT_DELIVERIES}, element and size) and added to the error: a loop seen once in a
 * long run still says which boxes were being measured when it happened.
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
  const Native = window.ResizeObserver;
  if (typeof Native === "function") {
    window.ResizeObserver = class extends Native {
      constructor(callback: ResizeObserverCallback) {
        super((entries, observer) => {
          for (const entry of entries) {
            const { width, height } = entry.contentRect;
            recent.push(`${name(entry.target)} ${Math.round(width)}x${Math.round(height)}`);
          }
          recent.splice(0, Math.max(0, recent.length - keep));
          callback(entries, observer);
        });
      }
    };
  }
  window.addEventListener("error", (event) => {
    if (typeof event.message === "string" && event.message.includes("ResizeObserver loop")) {
      const last = recent.length === 0 ? "" : ` (last deliveries: ${recent.join("; ")})`;
      // biome-ignore lint/suspicious/noConsole: the guard fails the test on console errors.
      console.error(`uncaught: ${event.message}${last}`);
    }
  });
}

/** How many deliveries the error names (the constant inside the script, for the tests). */
export const RECENT_DELIVERIES = 8;
