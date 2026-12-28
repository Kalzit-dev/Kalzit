import { act, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CodeSample } from "../features/alerting/shared";
import { QueryPreview } from "./QueryPreview";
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

  it("names a block of text while it is a stop, and gives it no role otherwise", () => {
    vi.stubGlobal("ResizeObserver", FakeResizeObserver);
    render(<CodeSample label="Signatur">POST / HTTP/1.1</CodeSample>);
    const code = screen.getByText("POST / HTTP/1.1");
    expect(code.getAttribute("role")).toBeNull();
    size(code, [600, 100], [200, 100]);
    expect(screen.getByRole("group", { name: "Signatur" })).toBe(code);
  });

  it("names the query a dialog shows by the label above it", () => {
    vi.stubGlobal("ResizeObserver", FakeResizeObserver);
    render(<QueryPreview label="Abfrage" query={{ sql: "SELECT 1" }} />);
    const query = screen.getByText("SELECT 1");
    size(query, [600, 100], [200, 100]);
    expect(screen.getByRole("group", { name: "Abfrage" })).toBe(query);
  });

  it("leaves the height out for a box that only scrolls sideways", () => {
    vi.stubGlobal("ResizeObserver", FakeResizeObserver);
    render(<Box sideways />);
    const box = screen.getByRole("region", { name: "Werte" });
    size(box, [200, 600], [200, 100]);
    expect(box.getAttribute("tabindex")).toBeNull();
  });
});
