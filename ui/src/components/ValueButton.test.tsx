import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ValueButton } from "./ValueButton";

describe("ValueButton", () => {
  it("answers a click, Enter and Space, and never sends the form around it", async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    const onSubmit = vi.fn((event: { preventDefault: () => void }) => event.preventDefault());
    render(
      <form onSubmit={onSubmit}>
        <ValueButton onClick={onClick}>Ada</ValueButton>
      </form>,
    );
    const button = screen.getByRole("button", { name: "Ada" });
    await user.click(button);
    button.focus();
    await user.keyboard("{Enter}");
    await user.keyboard(" ");
    expect(onClick).toHaveBeenCalledTimes(3);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("says whether it is selected only where it can be, and which one is current", () => {
    const { rerender } = render(<ValueButton>Ada</ValueButton>);
    const button = screen.getByRole("button", { name: "Ada" });
    expect(button.hasAttribute("aria-pressed")).toBe(false);
    expect(button.hasAttribute("aria-current")).toBe(false);
    rerender(<ValueButton pressed={false}>Ada</ValueButton>);
    expect(button.getAttribute("aria-pressed")).toBe("false");
    rerender(<ValueButton pressed>Ada</ValueButton>);
    expect(button.getAttribute("aria-pressed")).toBe("true");
    rerender(<ValueButton current>Ada</ValueButton>);
    expect(button.getAttribute("aria-current")).toBe("true");
    rerender(<ValueButton current="step">Ada</ValueButton>);
    expect(button.getAttribute("aria-current")).toBe("step");
    rerender(<ValueButton current={false}>Ada</ValueButton>);
    expect(button.hasAttribute("aria-current")).toBe(false);
  });

  it("puts look, target and place into its classes", () => {
    render(
      <>
        <ValueButton>plain</ValueButton>
        <ValueButton look="value" cut title="a long value">
          value
        </ValueButton>
        <ValueButton mono target="pad" aria-label="Open trace 1f">
          1f
        </ValueButton>
        <ValueButton strong target="line" className="place">
          robot
        </ValueButton>
      </>,
    );
    const classOf = (name: string) => screen.getByRole("button", { name }).className;
    expect(classOf("plain")).toBe("value-button");
    expect(classOf("value")).toBe("value-button value-button--value value-button--cut");
    expect(classOf("Open trace 1f")).toBe("value-button value-button--mono target-pad");
    expect(classOf("robot")).toBe("value-button value-button--strong value-button--line place");
  });
});
