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

/** The colour passed on last. */
const last = (onChange: ReturnType<typeof vi.fn>): unknown => onChange.mock.lastCall?.[0];

/** A form that keeps the colour it is given, with a reset from outside. */
function Kept() {
  const [color, setColor] = useState<string | null>("#aabbcc");
  return (
    <>
      <Color value={color} onChange={(next) => setColor(next)} />
      <button type="button" onClick={() => setColor(null)}>
        Reset
      </button>
    </>
  );
}

describe("ColorInput", () => {
  it("passes a full colour on while typing and null while the text is none", () => {
    const onChange = vi.fn();
    render(<Color onChange={onChange} />);
    fireEvent.change(hex(), { target: { value: "#AABB" } });
    expect(last(onChange)).toBeNull();
    expect(hex().getAttribute("aria-invalid")).toBe("true");
    fireEvent.change(hex(), { target: { value: "#AABBCC" } });
    expect(last(onChange)).toBe("#aabbcc");
    expect(hex().hasAttribute("aria-invalid")).toBe(false);
    expect(picker().value).toBe("#aabbcc");
  });

  it("takes the short form on Enter or on leaving, in full", async () => {
    const onChange = vi.fn();
    render(<Color onChange={onChange} />);
    await userEvent.clear(hex());
    await userEvent.type(hex(), "#abc");
    expect(last(onChange)).toBeNull();
    await userEvent.keyboard("{Enter}");
    expect(last(onChange)).toBe("#aabbcc");
    expect(hex().value).toBe("#aabbcc");
  });

  it("takes six digits without the # only where that is allowed", () => {
    const onChange = vi.fn();
    const { rerender } = render(<Color onChange={onChange} />);
    fireEvent.change(hex(), { target: { value: "aabbcc" } });
    expect(last(onChange)).toBeNull();
    rerender(<Color onChange={onChange} hashOptional />);
    fireEvent.change(hex(), { target: { value: "ddeeff" } });
    expect(last(onChange)).toBe("#ddeeff");
  });

  it("follows the picker and a value changed elsewhere", () => {
    const onChange = vi.fn();
    const { rerender } = render(<Color onChange={onChange} />);
    fireEvent.change(picker(), { target: { value: "#445566" } });
    expect(last(onChange)).toBe("#445566");
    expect(hex().value).toBe("#445566");
    rerender(<Color onChange={onChange} value="#778899" />);
    expect(hex().value).toBe("#778899");
  });

  it("empties on a reset to none, but keeps a half-typed text", async () => {
    render(<Kept />);
    await userEvent.type(hex(), "{Backspace}");
    // The form holds null now; the typing goes on.
    expect(hex().value).toBe("#aabbc");
    await userEvent.type(hex(), "d");
    expect(picker().value).toBe("#aabbcd");
    await userEvent.click(screen.getByRole("button", { name: "Reset" }));
    expect(hex().value).toBe("#");
    expect(picker().value).toBe("#000000");
    expect(hex().hasAttribute("aria-invalid")).toBe(false);
  });

  it("shows none again when a typed-over color comes back and goes, as undo and redo do", () => {
    const { rerender } = render(<Color value="#aabbcc" />);
    fireEvent.change(hex(), { target: { value: "" } });
    rerender(<Color value={null} />);
    rerender(<Color value="#aabbcc" />);
    expect(hex().value).toBe("#aabbcc");
    rerender(<Color value={null} />);
    expect(hex().value).toBe("#");
    expect(picker().value).toBe("#000000");
  });

  it("tells an emptied field from a wrong text", () => {
    const onChange = vi.fn();
    render(<Color onChange={onChange} />);
    fireEvent.change(hex(), { target: { value: "" } });
    expect(onChange).toHaveBeenLastCalledWith(null, { empty: true, invalid: false });
    expect(hex().hasAttribute("aria-invalid")).toBe(false);
    fireEvent.change(hex(), { target: { value: "#zz" } });
    expect(onChange).toHaveBeenLastCalledWith(null, { empty: false, invalid: true });
    // Without words of the caller the kit says it.
    expect(screen.getByRole("status").textContent).toContain("That is not a color");
  });

  it("changes nothing when a field nobody typed in is left", async () => {
    const onChange = vi.fn();
    const onCommit = vi.fn();
    render(<Color value="#ABC" onChange={onChange} onCommit={onCommit} />);
    await userEvent.click(hex());
    await userEvent.tab();
    expect(onChange).not.toHaveBeenCalled();
    expect(onCommit).not.toHaveBeenCalled();
  });

  it("commits once the person is done, not with every step", async () => {
    const onChange = vi.fn();
    const onCommit = vi.fn();
    render(<Color onChange={onChange} onCommit={onCommit} />);
    fireEvent.input(picker(), { target: { value: "#445566" } });
    fireEvent.input(picker(), { target: { value: "#778899" } });
    expect(last(onChange)).toBe("#778899");
    expect(onCommit).not.toHaveBeenCalled();
    picker().dispatchEvent(new Event("change", { bubbles: true }));
    expect(onCommit.mock.calls).toEqual([["#778899"]]);

    await userEvent.clear(hex());
    await userEvent.type(hex(), "#ab");
    await userEvent.tab();
    // A wrong text is not committed.
    expect(onCommit).toHaveBeenCalledTimes(1);
    await userEvent.type(hex(), "c");
    await userEvent.tab();
    expect(onCommit).toHaveBeenLastCalledWith("#aabbcc");
  });

  it("leaves the Enter of an input method alone", () => {
    const onCommit = vi.fn();
    render(<Color onCommit={onCommit} />);
    fireEvent.change(hex(), { target: { value: "#abc" } });
    fireEvent.keyDown(hex(), { key: "Enter", isComposing: true });
    expect(onCommit).not.toHaveBeenCalled();
    fireEvent.keyDown(hex(), { key: "Enter" });
    expect(onCommit).toHaveBeenCalledWith("#aabbcc");
  });

  it("is off as a whole when it is disabled", () => {
    render(<Color disabled />);
    expect(hex().disabled).toBe(true);
    expect(picker().disabled).toBe(true);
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

  it("has no chosen swatch while an own colour is, and its button opens again each time", async () => {
    const open = vi.fn();
    render(
      <SwatchGroup
        label="Shade"
        hideLabel
        value={null}
        onChange={() => undefined}
        options={[{ value: "red", label: "Red", swatch: <i /> }]}
        action={
          <button type="button" aria-pressed onClick={open}>
            Own color
          </button>
        }
      />,
    );
    expect(screen.getByRole("group", { name: "Shade" })).toBeTruthy();
    expect(screen.getByRole<HTMLInputElement>("radio", { name: "Red" }).checked).toBe(false);
    await userEvent.click(screen.getByRole("button", { name: "Own color" }));
    await userEvent.click(screen.getByRole("button", { name: "Own color" }));
    expect(open).toHaveBeenCalledTimes(2);
  });
});
