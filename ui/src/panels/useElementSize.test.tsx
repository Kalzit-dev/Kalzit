import { act, render, screen } from "@testing-library/react";
import { type RefObject, useRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useElementSize } from "./useElementSize";

/** Counts the observer's flushSync calls; each one also commits whatever React still has pending. */
const flushes = vi.hoisted(() => ({ count: 0 }));
vi.mock("react-dom", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-dom")>();
  return {
    ...actual,
    flushSync: <R,>(work: () => R): R => {
      flushes.count += 1;
      return actual.flushSync(work);
    },
  };
});

function Probe({ name }: { name: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const { width, height } = useElementSize(ref);
  return (
    <div ref={ref} data-probe={name}>
      <output aria-label={name}>{`${width}x${height}`}</output>
    </div>
  );
}

/** Measures an element another component renders. */
function Reader({ target, name }: { target: RefObject<HTMLDivElement | null>; name: string }) {
  const { width, height } = useElementSize(target);
  return <output aria-label={name}>{`${width}x${height}`}</output>;
}

/** One box and two hooks that measure it; either may go away first. */
function Shared({ a, b }: { a: boolean; b: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  return (
    <>
      <div ref={ref} data-probe="box" />
      {a ? <Reader target={ref} name="a" /> : null}
      {b ? <Reader target={ref} name="b" /> : null}
    </>
  );
}

/** A box that shows up only after the hook mounted, as a chart's box does once rows arrive. */
function Late({ shown }: { shown: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const { width, height } = useElementSize(ref);
  return (
    <>
      {shown ? <div ref={ref} data-probe="late" /> : null}
      <output aria-label="late">{`${width}x${height}`}</output>
    </>
  );
}

/** One hook whose element is replaced by another, as a chart's box is when its layout changes. */
function Swapped({ at }: { at: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const { width, height } = useElementSize(ref);
  return (
    <>
      <div key={at} ref={ref} data-probe={at} />
      <output aria-label="swapped">{`${width}x${height}`}</output>
    </>
  );
}

/** Shows the root font size the hook handed out with the last measurement. */
function Rem() {
  const ref = useRef<HTMLDivElement>(null);
  const { rem } = useElementSize(ref);
  return (
    <div ref={ref} data-probe="rem">
      <output aria-label="rem">{rem}</output>
    </div>
  );
}

type Entry = { target: Element; contentRect: { width: number; height: number } };
type Callback = (entries: Entry[]) => void;

/**
 * What the observer was asked to do. The hook keeps one observer for the whole module, so the
 * stub records into this object, which each test resets.
 */
const seen = {
  callbacks: [] as Callback[],
  observed: [] as Element[],
  unobserved: [] as Element[],
};

class FakeObserver {
  constructor(callback: Callback) {
    seen.callbacks.push(callback);
  }
  observe(element: Element) {
    seen.observed.push(element);
  }
  unobserve(element: Element) {
    seen.unobserved.push(element);
  }
  disconnect() {}
}

/** Until it, a box that arrives after a size was rendered is not observed (`sizeObserver`). */
const nextFrame = () => new Promise((done) => requestAnimationFrame(done));

describe("useElementSize", () => {
  const scope = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean | undefined };
  const actEnvironment = scope.IS_REACT_ACT_ENVIRONMENT;
  // The module keeps one observer, made on the first measurement in this file.
  const deliver: Callback = (entries) => seen.callbacks[0]?.(entries);

  beforeEach(() => {
    seen.observed.length = 0;
    seen.unobserved.length = 0;
    vi.stubGlobal("ResizeObserver", FakeObserver);
  });

  afterEach(async () => {
    scope.IS_REACT_ACT_ENVIRONMENT = actEnvironment;
    await nextFrame();
  });

  it("renders new sizes before the browser paints, all charts from one observer", () => {
    const { container } = render(
      <>
        <Probe name="a" />
        <Probe name="b" />
      </>,
    );
    // One observer serves every measured element.
    expect(seen.callbacks).toHaveLength(1);
    const target = (name: string) =>
      container.querySelector(`[data-probe="${name}"]`) as HTMLElement;
    // A real observer calls back outside React, between layout and paint; act() would hide
    // whether the update is synchronous.
    scope.IS_REACT_ACT_ENVIRONMENT = false;
    deliver([
      { target: target("a"), contentRect: { width: 321, height: 123 } },
      { target: target("b"), contentRect: { width: 200, height: 100 } },
    ]);
    // Read at once, with no await: a deferred render would still show the old sizes here.
    expect(screen.getByRole("status", { name: "a" }).textContent).toBe("321x123");
    expect(screen.getByRole("status", { name: "b" }).textContent).toBe("200x100");
  });

  it("renders nothing for a report of the size it already shows", () => {
    const { container } = render(<Probe name="d" />);
    const box = container.querySelector('[data-probe="d"]') as HTMLElement;
    scope.IS_REACT_ACT_ENVIRONMENT = false;
    deliver([{ target: box, contentRect: { width: 300, height: 150 } }]);
    expect(screen.getByRole("status", { name: "d" }).textContent).toBe("300x150");
    // The observer's first report of a new box, a box that moved by less than a pixel and a box
    // without width yet all carry the size shown. A flushSync for them would run the effects
    // React has pending and commit what they set inside the observer's callback, where a
    // changed size of another observed box is a "ResizeObserver loop" (the panel editor's
    // variables, committed with the first report of the preview's new table).
    const before = flushes.count;
    deliver([{ target: box, contentRect: { width: 300, height: 150 } }]);
    deliver([{ target: box, contentRect: { width: 300.4, height: 150.2 } }]);
    deliver([{ target: box, contentRect: { width: 0, height: 150 } }]);
    expect(flushes.count).toBe(before);
    // A real change still renders before the browser paints.
    deliver([{ target: box, contentRect: { width: 280, height: 150 } }]);
    expect(flushes.count).toBe(before + 1);
    expect(screen.getByRole("status", { name: "d" }).textContent).toBe("280x150");
  });

  it("keeps the size of a hidden box, and takes the one it comes back with", () => {
    const { container } = render(<Probe name="h" />);
    const box = container.querySelector('[data-probe="h"]') as HTMLElement;
    const text = () => screen.getByRole("status", { name: "h" }).textContent;
    scope.IS_REACT_ACT_ENVIRONMENT = false;
    deliver([{ target: box, contentRect: { width: 300, height: 150 } }]);
    const before = flushes.count;
    // Hidden (another tab, a folded row): 0 x 0 is no size to draw at.
    deliver([{ target: box, contentRect: { width: 0, height: 0 } }]);
    expect(flushes.count).toBe(before);
    expect(text()).toBe("300x150");
    deliver([{ target: box, contentRect: { width: 420, height: 180 } }]);
    expect(flushes.count).toBe(before + 1);
    expect(text()).toBe("420x180");
  });

  it("renders nothing for a new element's report of the size the old one had", async () => {
    const { container, rerender } = render(<Swapped at="first" />);
    const box = (at: string) => container.querySelector(`[data-probe="${at}"]`) as HTMLElement;
    act(() => deliver([{ target: box("first"), contentRect: { width: 300, height: 150 } }]));
    const old = box("first");
    rerender(<Swapped at="second" />);
    expect(seen.unobserved).toContain(old);
    // It came in the frame whose report was just rendered, so it is observed from the next one on.
    expect(seen.observed).not.toContain(box("second"));
    await nextFrame();
    expect(seen.observed).toContain(box("second"));
    scope.IS_REACT_ACT_ENVIRONMENT = false;
    const before = flushes.count;
    deliver([{ target: box("second"), contentRect: { width: 300, height: 150 } }]);
    // A late report of the element that is gone changes nothing either.
    deliver([{ target: old, contentRect: { width: 90, height: 40 } }]);
    expect(flushes.count).toBe(before);
    expect(screen.getByRole("status", { name: "swapped" }).textContent).toBe("300x150");
  });

  it("counts a box a layout unit short of a whole pixel as that pixel", () => {
    const { container } = render(<Probe name="c" />);
    const box = container.querySelector('[data-probe="c"]') as HTMLElement;
    act(() => deliver([{ target: box, contentRect: { width: 256, height: 232 } }]));
    expect(screen.getByRole("status", { name: "c" }).textContent).toBe("256x232");
    // The grid's tracks shift by 1/64 px as a dragged panel's placeholder moves.
    act(() => deliver([{ target: box, contentRect: { width: 255.984375, height: 232 } }]));
    expect(screen.getByRole("status", { name: "c" }).textContent).toBe("256x232");
    // A box that really is smaller still rounds down.
    act(() => deliver([{ target: box, contentRect: { width: 255.5, height: 231.9 } }]));
    expect(screen.getByRole("status", { name: "c" }).textContent).toBe("255x231");
  });

  it.each([
    ["a", "b"],
    ["b", "a"],
  ] as const)(
    "keeps a shared element observed until both hooks are gone (%s first)",
    (first, last) => {
      const shown = { a: true, b: true };
      const { container, rerender } = render(<Shared {...shown} />);
      const box = container.querySelector('[data-probe="box"]') as HTMLElement;
      // Observed once, for both hooks.
      expect(seen.observed.filter((element) => element === box)).toHaveLength(1);

      shown[first] = false;
      rerender(<Shared {...shown} />);
      expect(seen.unobserved).not.toContain(box);
      // The remaining hook still gets the new size.
      act(() => deliver([{ target: box, contentRect: { width: 300, height: 150 } }]));
      expect(screen.getByRole("status", { name: last }).textContent).toBe("300x150");

      shown[last] = false;
      rerender(<Shared {...shown} />);
      expect(seen.unobserved.filter((element) => element === box)).toHaveLength(1);
    },
  );

  it("hands out the root font size read with each measurement, not while rendering", () => {
    const root = document.documentElement;
    const { container } = render(<Rem />);
    const box = container.querySelector('[data-probe="rem"]') as HTMLElement;
    // A denser or roomier look sets another root font size, which resizes the boxes.
    root.style.fontSize = "20px";
    try {
      act(() => deliver([{ target: box, contentRect: { width: 300, height: 150 } }]));
      expect(screen.getByRole("status", { name: "rem" }).textContent).toBe("20");
      // The font size alone, in a box of the same pixels: rendered once, and only once.
      scope.IS_REACT_ACT_ENVIRONMENT = false;
      root.style.fontSize = "18px";
      const before = flushes.count;
      deliver([{ target: box, contentRect: { width: 300, height: 150 } }]);
      deliver([{ target: box, contentRect: { width: 300, height: 150 } }]);
      expect(flushes.count).toBe(before + 1);
      expect(screen.getByRole("status", { name: "rem" }).textContent).toBe("18");
    } finally {
      root.style.removeProperty("font-size");
    }
  });

  it("measures a box that appears after the hook mounted, and lets go of one that leaves", () => {
    const { container, rerender } = render(<Late shown={false} />);
    // Nothing to measure yet: the fallback size, and nothing observed.
    expect(screen.getByRole("status", { name: "late" }).textContent).toBe("640x220");
    expect(seen.observed).toHaveLength(0);

    rerender(<Late shown />);
    const box = container.querySelector('[data-probe="late"]') as HTMLElement;
    expect(seen.observed).toContain(box);
    act(() => deliver([{ target: box, contentRect: { width: 280, height: 160 } }]));
    expect(screen.getByRole("status", { name: "late" }).textContent).toBe("280x160");

    rerender(<Late shown={false} />);
    expect(seen.unobserved).toContain(box);
  });
});
