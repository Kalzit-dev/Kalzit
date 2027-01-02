import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { commitSizes, quietResizeObserver, sizeObserver } from "./quietResizeObserver";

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
    nextFrame();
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
    nextFrame();
    expect(watched.size).toBe(0);
  });
});

describe("sizeObserver", () => {
  beforeEach(() => {
    frames = [];
    vi.stubGlobal("ResizeObserver", FakeObserver);
    vi.stubGlobal("requestAnimationFrame", (run: FrameRequestCallback) => frames.push(run));
  });
  afterEach(() => {
    nextFrame();
    vi.unstubAllGlobals();
  });
  const box = () => document.createElement("div");

  it("observes at once, and what comes with a render inside a report from the next frame on", () => {
    const sizes = sizeObserver(() => undefined);
    const { watched } = FakeObserver.last;
    const [first, second, third, gone] = [box(), box(), box(), box()];
    sizes.observe(first);
    expect([...watched]).toEqual([first]);

    commitSizes(() => {
      sizes.observe(second);
      sizes.observe(gone);
    });
    // Nor what that render sets off after it, in the same round of reports.
    sizes.observe(third);
    sizes.unobserve(gone);
    expect([...watched]).toEqual([first]);

    nextFrame();
    expect([...watched]).toEqual([first, second, third]);
    const later = box();
    sizes.observe(later);
    expect(watched.has(later)).toBe(true);
  });

  it("takes up nothing more once it is disconnected", () => {
    const sizes = sizeObserver(() => undefined);
    const { watched } = FakeObserver.last;
    commitSizes(() => sizes.observe(box()));
    sizes.disconnect();
    nextFrame();
    expect(watched.size).toBe(0);
  });
});

describe("the app's observers", () => {
  // With an answer of their own to a render inside a report, or on a page without charts.
  const OWN = [
    "lib/quietResizeObserver.ts",
    "components/FloatingTooltip.tsx",
    "features/settings/CalciteCrystal.tsx",
    "features/settings/signInPage/SignInPreview.tsx",
    "kitGallery/GalleryParts.tsx",
  ];

  it("come from here", () => {
    const src = resolve(import.meta.dirname, "..");
    const direct = readdirSync(src, { recursive: true, encoding: "utf8" })
      .map((file) => file.replaceAll("\\", "/"))
      .filter((file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file))
      .filter((file) => readFileSync(resolve(src, file), "utf8").includes("new ResizeObserver("));
    expect(direct.sort()).toEqual([...OWN].sort());
  });
});
