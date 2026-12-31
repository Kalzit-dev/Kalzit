import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { FocusPointField } from "./FocusPointField";

function show(disabled = false) {
  const onChange = vi.fn();
  render(
    <FocusPointField
      src="/x.png"
      value={{ x: 50, y: 98 }}
      onChange={onChange}
      areaLabel="Focus point"
      numbersLabel="In numbers"
      xLabel="Left"
      yLabel="Top"
      disabled={disabled}
    />,
  );
  return { onChange, area: screen.getByRole("button", { name: "Focus point" }) };
}

describe("FocusPointField", () => {
  it("moves with the arrow keys and stops at the edge", () => {
    const { onChange, area } = show();
    fireEvent.keyDown(area, { key: "ArrowLeft" });
    expect(onChange).toHaveBeenLastCalledWith({ x: 45, y: 98 });
    fireEvent.keyDown(area, { key: "ArrowDown" });
    expect(onChange).toHaveBeenLastCalledWith({ x: 50, y: 100 });
    expect(area.style.getPropertyValue("--focus-x")).toBe("50%");
  });

  it("stays where it is while it is disabled", () => {
    const { onChange, area } = show(true);
    fireEvent.keyDown(area, { key: "ArrowLeft" });
    expect(onChange).not.toHaveBeenCalled();
  });
});
