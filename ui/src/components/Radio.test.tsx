import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createRef, useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { Input } from "./Field";
import { Radio, RadioGroup, type RadioGroupProps } from "./Radio";
import { SwatchGroup } from "./SwatchGroup";

type Length = "one" | "range" | "any";

function Lengths({
  initial = "one",
  onChange,
  ...props
}: Partial<Omit<RadioGroupProps<Length>, "children" | "onChange">> & {
  initial?: Length | null;
  onChange?: (value: Length) => void;
}) {
  const [value, setValue] = useState<Length | null>(initial);
  return (
    <RadioGroup
      label="Path length"
      {...props}
      value={value}
      onChange={(next) => {
        setValue(next);
        onChange?.(next);
      }}
    >
      <Radio value="one" label="One step" description="Direct neighbours" />
      <Input aria-label="From" />
      <Input aria-label="To" />
      <Radio value="range" label="A range" detail="1 to 3" />
      <Radio value="any" label="Any" />
    </RadioGroup>
  );
}

const radio = (name: string) => screen.getByRole<HTMLInputElement>("radio", { name });

describe("RadioGroup", () => {
  it("is a named group; a radio is named by its label and described by its second line", () => {
    render(<Lengths />);
    expect(screen.getByRole("radiogroup", { name: "Path length" })).toBeTruthy();
    const one = radio("One step");
    expect(one.checked).toBe(true);
    const description = one.getAttribute("aria-describedby") ?? "";
    expect(document.getElementById(description)?.textContent).toBe("Direct neighbours");
    expect(radio("A range 1 to 3").checked).toBe(false);
  });

  it("chooses with a click anywhere on the line", async () => {
    const onChange = vi.fn();
    render(<Lengths initial={null} onChange={onChange} />);
    expect(screen.getAllByRole<HTMLInputElement>("radio").some((r) => r.checked)).toBe(false);
    await userEvent.click(screen.getByText("Direct neighbours"));
    expect(onChange).toHaveBeenLastCalledWith("one");
    await userEvent.click(screen.getByText("Any"));
    expect(onChange).toHaveBeenLastCalledWith("any");
  });

  it("reaches every radio with the arrow keys, past the fields between them", async () => {
    const onChange = vi.fn();
    render(<Lengths onChange={onChange} />);
    await userEvent.tab();
    expect(document.activeElement).toBe(radio("One step"));
    await userEvent.keyboard("{ArrowDown}");
    expect(document.activeElement).toBe(radio("A range 1 to 3"));
    await userEvent.keyboard("{ArrowDown}");
    expect(document.activeElement).toBe(radio("Any"));
    await userEvent.keyboard("{ArrowUp}{ArrowUp}");
    expect(document.activeElement).toBe(radio("One step"));
    expect(onChange.mock.calls.flat()).toEqual(["range", "any", "range", "one"]);
    // The fields between stay stops of their own.
    await userEvent.tab();
    expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "From" }));
  });

  it("reads the error and the hint with the group, which is needed and wrong as a whole", () => {
    render(<Lengths hint="Longer paths take longer." error="Choose one." required />);
    expect(screen.getByRole("radiogroup").getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByRole("radiogroup").getAttribute("aria-required")).toBe("true");
    const ids = screen.getByRole("radiogroup").getAttribute("aria-describedby")?.split(" ") ?? [];
    expect(ids.map((id) => document.getElementById(id)?.textContent)).toEqual([
      "Choose one.",
      "Longer paths take longer.",
    ]);
  });

  it("keeps two groups apart", async () => {
    render(
      <>
        <Lengths label="First" />
        <Lengths label="Second" />
      </>,
    );
    const [first, , , second] = screen.getAllByRole<HTMLInputElement>("radio");
    expect(first?.name).not.toBe(second?.name);
    await userEvent.click(screen.getAllByText("Any")[0] as HTMLElement);
    expect(second?.checked).toBe(true);
  });

  it("shows none as chosen after a reset, and for a value without a radio", () => {
    const group = (value: Length | null) => (
      <RadioGroup label="Path length" value={value} onChange={() => undefined}>
        <Radio value="one" label="One step" />
        <Radio value="range" label="A range" />
      </RadioGroup>
    );
    const chosen = () => screen.getAllByRole<HTMLInputElement>("radio").map((r) => r.checked);
    const { rerender } = render(group("one"));
    expect(chosen()).toEqual([true, false]);
    rerender(group(null));
    expect(chosen()).toEqual([false, false]);
    rerender(group("any"));
    expect(chosen()).toEqual([false, false]);
  });

  it("takes the focus back at the chosen radio, else at the first", () => {
    const ref = createRef<Pick<HTMLElement, "focus">>();
    const { unmount } = render(<Lengths id="length" initial="range" ref={ref} />);
    expect(screen.getByRole("radiogroup").id).toBe("length");
    ref.current?.focus();
    expect(document.activeElement).toBe(radio("A range 1 to 3"));
    unmount();
    render(<Lengths initial={null} ref={ref} />);
    ref.current?.focus();
    expect(document.activeElement).toBe(radio("One step"));
  });

  it("focuses a radio of its own, not one of a part under a choice", () => {
    const ref = createRef<Pick<HTMLElement, "focus">>();
    render(
      <RadioGroup label="Color" value="own" onChange={() => undefined} ref={ref}>
        <SwatchGroup
          label="Shade"
          value="red"
          onChange={() => undefined}
          options={[{ value: "red", label: "Red", swatch: <i /> }]}
        />
        <Radio value="own" label="Own" />
      </RadioGroup>,
    );
    ref.current?.focus();
    expect(document.activeElement).toBe(radio("Own"));
  });
});
