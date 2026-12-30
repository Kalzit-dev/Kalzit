import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { Field } from "./Field";
import { NumberStepper } from "./NumberStepper";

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
    expect(button("Height: more").disabled).toBe(true);
    await user.click(button("Height: less"));
    expect(field().value).toBe("11");
    expect(button("Height: more").disabled).toBe(false);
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
