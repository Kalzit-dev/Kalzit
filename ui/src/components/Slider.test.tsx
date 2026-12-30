import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Field } from "./Field";
import { Slider } from "./Slider";

describe("Slider", () => {
  it("is named and described by its field, and shows its value", () => {
    render(
      <Field label="Width" hint="In pixels">
        <Slider min={1} max={8} value={3} onChange={() => undefined} />
      </Field>,
    );
    const slider = screen.getByRole<HTMLInputElement>("slider", { name: "Width" });
    expect(slider.value).toBe("3");
    expect(slider.min).toBe("1");
    expect(slider.max).toBe("8");
    expect(slider.step).toBe("1");
    expect(slider.getAttribute("aria-valuetext")).toBeNull();
    const hint = document.getElementById(slider.getAttribute("aria-describedby") ?? "");
    expect(hint?.textContent).toBe("In pixels");
    const output = screen.getByRole<HTMLOutputElement>("status");
    expect(output.textContent).toBe("3");
    expect(output.htmlFor.contains(slider.id)).toBe(true);
  });

  it("keeps the field's description beside its own", () => {
    render(
      <>
        <Field label="Width" hint="In pixels">
          <Slider aria-describedby="more" min={1} max={8} value={3} onChange={() => undefined} />
        </Field>
        <p id="more">Applies at once</p>
      </>,
    );
    const texts = (screen.getByRole("slider").getAttribute("aria-describedby") ?? "")
      .split(" ")
      .map((id) => document.getElementById(id)?.textContent);
    expect(texts).toEqual(["In pixels", "Applies at once"]);
  });

  it("shows and reads a number as the language writes it", () => {
    render(
      <Slider aria-label="Nodes" min={0} max={5000} value={1500} onChange={() => undefined} />,
    );
    expect(screen.getByRole("status").textContent).toBe("1,500");
    expect(screen.getByRole("slider").getAttribute("aria-valuetext")).toBe("1,500");
  });

  it("hands on a number", () => {
    const onChange = vi.fn();
    render(<Slider aria-label="Width" min={1} max={8} value={3} onChange={onChange} />);
    fireEvent.change(screen.getByRole("slider"), { target: { value: "5" } });
    expect(onChange).toHaveBeenCalledWith(5);
  });

  it("says a value in words where the number says nothing", () => {
    render(
      <Slider
        aria-label="Graph at"
        min={0}
        max={3}
        value={0}
        valueText="1 June 2026"
        onChange={() => undefined}
      />,
    );
    expect(screen.getByRole("slider").getAttribute("aria-valuetext")).toBe("1 June 2026");
    expect(screen.getByRole("status").textContent).toBe("1 June 2026");
  });
});
