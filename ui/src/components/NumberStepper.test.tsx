import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { Field } from "./Field";
import { NumberInput, NumberStepper } from "./NumberStepper";

function Height({ start = 8, onChange }: { start?: number; onChange?: (value: number) => void }) {
  const [value, setValue] = useState(start);
  return (
    <Field label="Height">
      <NumberStepper
        value={value}
        min={2}
        max={12}
        lessLabel="Height: less"
        moreLabel="Height: more"
        onChange={(next) => {
          setValue(next);
          onChange?.(next);
        }}
      />
    </Field>
  );
}

const field = () => screen.getByRole<HTMLInputElement>("spinbutton", { name: "Height" });
const button = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name });

describe("NumberStepper", () => {
  it("moves by one and stops at the limits", async () => {
    const user = userEvent.setup();
    render(<Height start={11} />);
    await user.click(button("Height: more"));
    expect(field().value).toBe("12");
    // At the limit the button is off but keeps the focus, and a press changes nothing.
    expect(button("Height: more").getAttribute("aria-disabled")).toBe("true");
    expect(document.activeElement).toBe(button("Height: more"));
    await user.keyboard("{Enter}");
    expect(field().value).toBe("12");
    await user.click(button("Height: less"));
    expect(field().value).toBe("11");
    expect(button("Height: more").getAttribute("aria-disabled")).toBeNull();
  });

  it("takes a typed number with Enter or on leaving, within the limits", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Height onChange={onChange} />);
    await user.clear(field());
    await user.type(field(), "10");
    expect(onChange).not.toHaveBeenCalled();
    await user.keyboard("{Enter}");
    expect(onChange).toHaveBeenLastCalledWith(10);
    await user.clear(field());
    await user.type(field(), "99");
    await user.tab();
    expect(onChange).toHaveBeenLastCalledWith(12);
    expect(field().value).toBe("12");
    expect(onChange).toHaveBeenCalledTimes(2);
  });

  it("takes Enter for itself: the form around it is not sent", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn((event: { preventDefault: () => void }) => event.preventDefault());
    render(
      <form onSubmit={onSubmit}>
        <Height />
        <button type="submit">Save</button>
      </form>,
    );
    await user.type(field(), "{Enter}");
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("goes back from an empty or wrong entry", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Height onChange={onChange} />);
    await user.clear(field());
    await user.tab();
    expect(field().value).toBe("8");
    await user.clear(field());
    await user.type(field(), "3.5");
    await user.keyboard("{Enter}");
    expect(field().value).toBe("8");
    expect(onChange).not.toHaveBeenCalled();
  });

  it("follows a value that changes from outside", () => {
    const props = { min: 1, lessLabel: "less", moreLabel: "more", onChange: () => undefined };
    const { rerender } = render(<NumberStepper aria-label="Height" value={4} {...props} />);
    rerender(<NumberStepper aria-label="Height" value={6} {...props} />);
    expect(field().value).toBe("6");
  });
});

describe("NumberInput", () => {
  it("is the field alone, read with its hint, and takes a number on Enter", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <>
        <NumberInput
          aria-label="Column"
          aria-describedby="hint"
          value={4}
          min={0}
          max={24}
          onChange={onChange}
        />
        <p id="hint">From the left</p>
      </>,
    );
    expect(screen.queryByRole("button")).toBeNull();
    const column = screen.getByRole<HTMLInputElement>("spinbutton", { name: "Column" });
    expect(column.getAttribute("aria-describedby")).toBe("hint");
    await user.clear(column);
    await user.type(column, "30{Enter}");
    expect(onChange).toHaveBeenLastCalledWith(24);
  });
});
