import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { ColorInput, type ColorInputProps } from "./ColorInput";
import { SwatchGroup } from "./SwatchGroup";

function Color(props: Partial<ColorInputProps>) {
  return (
    <ColorInput
      value="#112233"
      onChange={() => undefined}
      pickerLabel="Pick a color"
      hexLabel="Hex value"
      {...props}
    />
  );
}

const hex = () => screen.getByRole<HTMLInputElement>("textbox", { name: "Hex value" });
const picker = () => screen.getByLabelText<HTMLInputElement>("Pick a color");

describe("ColorInput", () => {
  it("passes a full colour on while typing and null while the text is none", () => {
    const onChange = vi.fn();
    render(<Color onChange={onChange} />);
    fireEvent.change(hex(), { target: { value: "#AABB" } });
    expect(onChange).toHaveBeenLastCalledWith(null);
    expect(hex().getAttribute("aria-invalid")).toBe("true");
    fireEvent.change(hex(), { target: { value: "#AABBCC" } });
    expect(onChange).toHaveBeenLastCalledWith("#aabbcc");
    expect(hex().hasAttribute("aria-invalid")).toBe(false);
    expect(picker().value).toBe("#aabbcc");
  });

  it("takes the short form on Enter or on leaving, in full", async () => {
    const onChange = vi.fn();
    render(<Color onChange={onChange} />);
    await userEvent.clear(hex());
    await userEvent.type(hex(), "#abc");
    expect(onChange).toHaveBeenLastCalledWith(null);
    await userEvent.keyboard("{Enter}");
    expect(onChange).toHaveBeenLastCalledWith("#aabbcc");
    expect(hex().value).toBe("#aabbcc");
  });

  it("takes six digits without the # only where that is allowed", () => {
    const onChange = vi.fn();
    const { rerender } = render(<Color onChange={onChange} />);
    fireEvent.change(hex(), { target: { value: "aabbcc" } });
    expect(onChange).toHaveBeenLastCalledWith(null);
    rerender(<Color onChange={onChange} hashOptional />);
    fireEvent.change(hex(), { target: { value: "ddeeff" } });
    expect(onChange).toHaveBeenLastCalledWith("#ddeeff");
  });

  it("follows the picker and a value changed elsewhere", () => {
    const onChange = vi.fn();
    const { rerender } = render(<Color onChange={onChange} />);
    fireEvent.change(picker(), { target: { value: "#445566" } });
    expect(onChange).toHaveBeenLastCalledWith("#445566");
    expect(hex().value).toBe("#445566");
    rerender(<Color onChange={onChange} value="#778899" />);
    expect(hex().value).toBe("#778899");
  });

  it("announces the status and describes the field with it; an untouched # is not wrong", () => {
    render(
      <Color
        value={undefined}
        labelled
        status={({ color, invalid }) => ({ text: invalid ? "Wrong" : (color ?? "Type one") })}
      />,
    );
    const status = screen.getByRole("status");
    expect(status.textContent).toBe("Type one");
    expect(hex().getAttribute("aria-describedby")).toBe(status.id);
    expect(hex().hasAttribute("aria-invalid")).toBe(false);
    fireEvent.change(hex(), { target: { value: "#zz" } });
    expect(status.textContent).toBe("Wrong");
  });
});

function Shades({ onChange }: { onChange: (value: string) => void }) {
  const [value, setValue] = useState<"red" | "blue" | "own" | null>("red");
  return (
    <SwatchGroup
      label="Shade"
      value={value}
      onChange={(next) => {
        setValue(next);
        onChange(next);
      }}
      options={[
        { value: "red", label: "Red", swatch: <i /> },
        { value: "blue", label: "Blue", swatch: <i /> },
        { value: "own", label: "Own color", swatch: <i />, icon: "plus" },
      ]}
    >
      <p>More</p>
    </SwatchGroup>
  );
}

describe("SwatchGroup", () => {
  it("is a named group of radio buttons, each with its name", async () => {
    const onChange = vi.fn();
    render(<Shades onChange={onChange} />);
    expect(screen.getByRole("group", { name: "Shade" }).textContent).toContain("More");
    expect(screen.getAllByRole("radio")).toHaveLength(3);
    expect(screen.getByRole<HTMLInputElement>("radio", { name: "Red" }).checked).toBe(true);
    await userEvent.click(screen.getByTitle("Blue"));
    expect(onChange).toHaveBeenCalledWith("blue");
    expect(screen.getByRole<HTMLInputElement>("radio", { name: "Blue" }).checked).toBe(true);
  });

  it("is one tab stop, and the arrow keys choose", async () => {
    const onChange = vi.fn();
    render(<Shades onChange={onChange} />);
    await userEvent.tab();
    expect(document.activeElement).toBe(screen.getByRole("radio", { name: "Red" }));
    await userEvent.keyboard("{ArrowRight}");
    expect(onChange).toHaveBeenLastCalledWith("blue");
  });
});
