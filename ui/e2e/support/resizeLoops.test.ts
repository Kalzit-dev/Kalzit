import { afterEach, describe, expect, it, vi } from "vitest";
import { RECENT_DELIVERIES, reportResizeLoops } from "./resizeLoops";

const LOOP = "ResizeObserver loop completed with undelivered notifications.";

/** A stand-in for the browser's observer (jsdom has none): `deliver` calls back like a frame. */
class FakeObserver {
  static last: FakeObserver | undefined;
  constructor(readonly callback: ResizeObserverCallback) {
    FakeObserver.last = this;
  }
  observe() {}
  unobserve() {}
  disconnect() {}
  deliver(boxes: [Element, number, number][]) {
    const entries = boxes.map(
      ([target, width, height]) =>
        ({ target, contentRect: { width, height } }) as unknown as ResizeObserverEntry,
    );
    this.callback(entries, this as unknown as ResizeObserver);
  }
}

function box(className: string): Element {
  const element = document.createElement("div");
  element.className = className;
  return element;
}

describe("reportResizeLoops", () => {
  const native = window.ResizeObserver;
  afterEach(() => {
    window.ResizeObserver = native;
    vi.restoreAllMocks();
  });

  it("fails on a loop as before and names the boxes measured last", () => {
    window.ResizeObserver = FakeObserver as unknown as typeof ResizeObserver;
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    reportResizeLoops();

    // No delivery yet: the error is the browser's message alone.
    window.dispatchEvent(new ErrorEvent("error", { message: LOOP }));
    expect(errors).toHaveBeenLastCalledWith(`uncaught: ${LOOP}`);

    // The page's own callback still gets every entry.
    const seen: number[] = [];
    new window.ResizeObserver((entries) => seen.push(entries.length));
    const boxes: [Element, number, number][] = Array.from(
      { length: RECENT_DELIVERIES + 2 },
      (_, i) => [box(`pane pane--${i}`), 100 + i, 50.4],
    );
    FakeObserver.last?.deliver(boxes);
    expect(seen).toEqual([RECENT_DELIVERIES + 2]);

    window.dispatchEvent(new ErrorEvent("error", { message: LOOP }));
    const text = String(errors.mock.lastCall?.[0]);
    expect(text.startsWith(`uncaught: ${LOOP} (last deliveries: `)).toBe(true);
    // Only the last ones, oldest first, with tag, classes and whole-pixel size.
    expect(text).not.toContain("pane--0 ");
    expect(text).not.toContain("pane--1 ");
    expect(text).toContain("div.pane.pane--2 102x50; ");
    expect(text).toContain(
      `div.pane.pane--${RECENT_DELIVERIES + 1} ${101 + RECENT_DELIVERIES}x50)`,
    );

    // Other errors are not the guard's business here.
    const calls = errors.mock.calls.length;
    window.dispatchEvent(new ErrorEvent("error", { message: "something else" }));
    expect(errors.mock.calls.length).toBe(calls);
  });

  it("names the observed boxes whose new size was not delivered", () => {
    window.ResizeObserver = FakeObserver as unknown as typeof ResizeObserver;
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    reportResizeLoops();
    const sized = (className: string, width: number, height: number) => {
      const element = box(className);
      document.body.append(element);
      element.getBoundingClientRect = () => new DOMRect(0, 0, width, height);
      return element;
    };
    const grown = sized("grown", 328, 840);
    const steady = sized("steady", 100, 20);
    const gone = sized("gone", 60, 60);
    const observer = new window.ResizeObserver(() => {});
    for (const element of [grown, steady, gone]) observer.observe(element);
    FakeObserver.last?.deliver([
      [grown, 328, 825],
      [steady, 100, 20],
      [gone, 10, 10],
    ]);
    observer.unobserve(gone);

    window.dispatchEvent(new ErrorEvent("error", { message: LOOP }));
    const text = String(errors.mock.lastCall?.[0]);
    expect(text.endsWith(" (not delivered: div.grown 328x825 -> 328x840)")).toBe(true);
    for (const element of [grown, steady, gone]) element.remove();
  });
});
