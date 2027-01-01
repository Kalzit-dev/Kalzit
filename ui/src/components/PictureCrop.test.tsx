import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { CropPreview, PictureCrop } from "./PictureCrop";

const sides = { width: 400, height: 200 };
const square = { x: 100, y: 50, size: 100 };

function show() {
  const onChange = vi.fn();
  render(
    <PictureCrop
      src="blob:one"
      sides={sides}
      square={square}
      onChange={onChange}
      smallest={64}
      label="Part"
    />,
  );
  return { onChange, area: screen.getByRole("application", { name: "Part" }) };
}

describe("PictureCrop", () => {
  it("lays the picture so that the part fills the area", () => {
    const { area } = show();
    const style = area.querySelector("img")?.style;
    expect([style?.width, style?.height, style?.left, style?.top]).toEqual([
      "400%",
      "200%",
      "-100%",
      "-50%",
    ]);
  });

  it("moves with the arrow keys, further with Shift, and zooms with + and -", () => {
    const { onChange, area } = show();
    fireEvent.keyDown(area, { key: "ArrowRight" });
    expect(onChange).toHaveBeenLastCalledWith({ x: 102, y: 50, size: 100 });
    fireEvent.keyDown(area, { key: "ArrowUp", shiftKey: true });
    expect(onChange).toHaveBeenLastCalledWith({ x: 100, y: 40, size: 100 });
    fireEvent.keyDown(area, { key: "PageUp" });
    expect(onChange.mock.lastCall?.[0].size).toBe(91);
    fireEvent.keyDown(area, { key: "PageDown" });
    expect(onChange.mock.lastCall?.[0].size).toBe(110);
  });

  it("leaves other keys and the browser's shortcuts alone", () => {
    const { onChange, area } = show();
    fireEvent.keyDown(area, { key: "Tab" });
    fireEvent.keyDown(area, { key: "PageUp", ctrlKey: true });
    expect(onChange).not.toHaveBeenCalled();
  });

  it("follows the pointer with the picture", () => {
    const { onChange, area } = show();
    area.setPointerCapture = () => {};
    area.getBoundingClientRect = () => ({ width: 200 }) as DOMRect;
    fireEvent.pointerDown(area, { button: 0, pointerId: 1, clientX: 50, clientY: 50 });
    fireEvent.pointerMove(area, { pointerId: 1, clientX: 30, clientY: 60 });
    expect(onChange).toHaveBeenLastCalledWith({ x: 110, y: 45, size: 100 });
    fireEvent.pointerUp(area, { pointerId: 1 });
    onChange.mockClear();
    fireEvent.pointerMove(area, { pointerId: 1, clientX: 10, clientY: 10 });
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe("CropPreview", () => {
  it("shows the same part, hidden from screen readers", () => {
    const { container } = render(
      <CropPreview src="blob:one" sides={sides} square={square} size="large" />,
    );
    const preview = container.querySelector(".crop-preview--large");
    expect(preview?.getAttribute("aria-hidden")).toBe("true");
    expect(preview?.querySelector("img")?.style.width).toBe("400%");
  });
});
