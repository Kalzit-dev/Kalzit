import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { RangeSlider } from "./RangeSlider";

describe("RangeSlider", () => {
  it("is two named sliders on one range, each read in words", () => {
    render(
      <RangeSlider
        min={0}
        max={100}
        step={5}
        low={{ value: 20, label: "Cost from", valueText: "20 €" }}
        high={{ value: 80, label: "Cost to", valueText: "80 €" }}
        onLow={() => undefined}
        onHigh={() => undefined}
      />,
    );
    const from = screen.getByRole<HTMLInputElement>("slider", { name: "Cost from" });
    const to = screen.getByRole<HTMLInputElement>("slider", { name: "Cost to" });
    expect([from.value, to.value]).toEqual(["20", "80"]);
    expect([from.min, from.max, from.step]).toEqual(["0", "100", "5"]);
    expect(from.getAttribute("aria-valuetext")).toBe("20 €");
    expect(to.getAttribute("aria-valuetext")).toBe("80 €");
  });

  it("hands on each end on its own", () => {
    const onLow = vi.fn();
    const onHigh = vi.fn();
    render(
      <RangeSlider
        min={0}
        max={100}
        low={{ value: 20, label: "From" }}
        high={{ value: 80, label: "To" }}
        onLow={onLow}
        onHigh={onHigh}
      />,
    );
    fireEvent.change(screen.getByRole("slider", { name: "From" }), { target: { value: "30" } });
    expect(onLow).toHaveBeenCalledWith(30);
    expect(onHigh).not.toHaveBeenCalled();
    fireEvent.change(screen.getByRole("slider", { name: "To" }), { target: { value: "60" } });
    expect(onHigh).toHaveBeenCalledWith(60);
  });

  it("stops each handle at the other one, and says nothing when it stands there already", () => {
    const onLow = vi.fn();
    const onHigh = vi.fn();
    const slider = (low: number, high: number) => (
      <RangeSlider
        min={0}
        max={100}
        low={{ value: low, label: "From" }}
        high={{ value: high, label: "To" }}
        onLow={onLow}
        onHigh={onHigh}
      />
    );
    const { rerender } = render(slider(20, 80));
    fireEvent.change(screen.getByRole("slider", { name: "From" }), { target: { value: "90" } });
    expect(onLow).toHaveBeenLastCalledWith(80);
    fireEvent.change(screen.getByRole("slider", { name: "To" }), { target: { value: "10" } });
    expect(onHigh).toHaveBeenLastCalledWith(20);
    rerender(slider(80, 80));
    fireEvent.change(screen.getByRole("slider", { name: "From" }), { target: { value: "90" } });
    expect(onLow).toHaveBeenCalledTimes(1);
  });

  it("puts the lower handle in front where only that one can still move", () => {
    const slider = (low: number) => (
      <RangeSlider
        min={0}
        max={100}
        low={{ value: low, label: "From" }}
        high={{ value: 100, label: "To" }}
        onLow={() => undefined}
        onHigh={() => undefined}
      />
    );
    const { rerender } = render(slider(99));
    const inFront = () =>
      screen
        .getByRole("slider", { name: "From" })
        .classList.contains("range-slider__handle--front");
    expect(inFront()).toBe(false);
    rerender(slider(100));
    expect(inFront()).toBe(true);
  });
});
