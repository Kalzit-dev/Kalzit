import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { commitSizes, quietResizeObserver } from "./quietResizeObserver";

/** The browser's observer as far as the quiet one uses it: what it watches at the moment. */
class FakeObserver {
  static last: FakeObserver;
  readonly watched = new Set<Element>();
  constructor(readonly report: ResizeObserverCallback) {
    FakeObserver.last = this;
  }
  observe(element: Element) {
    this.watched.add(element);
  }
  unobserve(element: Element) {
    this.watched.delete(element);
  }
  disconnect() {
    this.watched.clear();
  }
}

let frames: FrameRequestCallback[] = [];
const nextFrame = () => {
  for (const run of frames.splice(0)) run(0);
};

describe("quietResizeObserver", () => {
  beforeEach(() => {
    frames = [];
    vi.stubGlobal("ResizeObserver", FakeObserver);
    vi.stubGlobal("requestAnimationFrame", (run: FrameRequestCallback) => frames.push(run));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("watches nothing while sizes render inside a report, and everything from the next frame on", () => {
    const quiet = quietResizeObserver(() => undefined);
    const { watched } = FakeObserver.last;
    const pane = document.createElement("div");
    const label = document.createElement("div");
    const late = document.createElement("div");
    quiet.observe(pane);
    quiet.observe(label);
    expect([...watched]).toEqual([pane, label]);

    commitSizes(() => {
      // What this render changes cannot be due in a report that is under way.
      expect(watched.size).toBe(0);
      // Nor can what it puts on the page or takes away.
      quiet.observe(late);
      quiet.unobserve(label);
      expect(watched.size).toBe(0);
    });
    // A second chart in the same frame asks for no second turn.
    commitSizes(() => undefined);
    expect(watched.size).toBe(0);
    expect(frames).toHaveLength(1);

    nextFrame();
    expect([...watched]).toEqual([pane, late]);
    quiet.stop();
  });

  it("stays stopped, also when it was stopped before its next frame", () => {
    const quiet = quietResizeObserver(() => undefined);
    const { watched } = FakeObserver.last;
    quiet.observe(document.createElement("div"));
    commitSizes(() => undefined);
    quiet.stop();
    nextFrame();
    expect(watched.size).toBe(0);
    commitSizes(() => undefined);
    expect(frames).toHaveLength(0);
  });
});
