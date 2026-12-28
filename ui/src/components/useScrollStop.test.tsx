import { act, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useScrollStop } from "./useScrollStop";

let report: () => void = () => undefined;

class FakeResizeObserver {
  constructor(callback: () => void) {
    report = callback;
  }
  observe() {}
  disconnect() {}
}

function Box({ sideways = false }: { sideways?: boolean }) {
  const { ref, stop } = useScrollStop({ sideways });
  return (
    <section ref={ref} aria-label="Werte" {...stop}>
      <p>Text</p>
    </section>
  );
}

function size(box: HTMLElement, content: [number, number], place: [number, number]) {
  const set = (name: string, value: number) =>
    Object.defineProperty(box, name, { configurable: true, value });
  set("scrollWidth", content[0]);
  set("scrollHeight", content[1]);
  set("clientWidth", place[0]);
  set("clientHeight", place[1]);
  act(() => report());
}

describe("useScrollStop", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("puts a box in the tab order while its content is higher or wider than it", () => {
    vi.stubGlobal("ResizeObserver", FakeResizeObserver);
    render(<Box />);
    const box = screen.getByRole("region", { name: "Werte" });
    expect(box.getAttribute("tabindex")).toBeNull();
    size(box, [200, 600], [200, 100]);
    expect(box.getAttribute("tabindex")).toBe("0");
    expect(box.hasAttribute("data-scroll-stop")).toBe(true);
    size(box, [200, 100], [200, 100]);
    expect(box.getAttribute("tabindex")).toBeNull();
    expect(box.hasAttribute("data-scroll-stop")).toBe(false);
    size(box, [600, 100], [200, 100]);
    expect(box.getAttribute("tabindex")).toBe("0");
  });

  it("leaves the height out for a box that only scrolls sideways", () => {
    vi.stubGlobal("ResizeObserver", FakeResizeObserver);
    render(<Box sideways />);
    const box = screen.getByRole("region", { name: "Werte" });
    size(box, [200, 600], [200, 100]);
    expect(box.getAttribute("tabindex")).toBeNull();
  });
});
